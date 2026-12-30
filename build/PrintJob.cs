using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Printing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

internal sealed class PdfSource
{
    public string path { get; set; }
    public int page { get; set; } // 1-based
}

// 每个打印任务一个进程。文档只打开一次，逐页向打印机 HDC 输出，不构造整页 PNG。
internal sealed class PdfPrinter : IDisposable
{
    private const string Dll = "pdfium.dll";
    [DllImport(Dll)] private static extern void FPDF_InitLibrary();
    [DllImport(Dll)] private static extern void FPDF_DestroyLibrary();
    [DllImport(Dll)] private static extern IntPtr FPDF_LoadDocument(byte[] path, IntPtr password);
    [DllImport(Dll)] private static extern int FPDF_GetPageCount(IntPtr doc);
    [DllImport(Dll)] private static extern void FPDF_CloseDocument(IntPtr doc);
    [DllImport(Dll)] private static extern IntPtr FPDF_LoadPage(IntPtr doc, int index);
    [DllImport(Dll)] private static extern void FPDF_ClosePage(IntPtr page);
    [DllImport(Dll)] private static extern float FPDF_GetPageWidthF(IntPtr page);
    [DllImport(Dll)] private static extern float FPDF_GetPageHeightF(IntPtr page);
    [DllImport(Dll)] private static extern int FPDF_RenderPage(IntPtr hdc, IntPtr page, int x, int y, int width, int height, int rotate, int flags);
    [DllImport("gdi32.dll")] private static extern int GetDeviceCaps(IntPtr dc, int index);
    [DllImport("gdi32.dll")] private static extern int SaveDC(IntPtr dc);
    [DllImport("gdi32.dll")] private static extern bool RestoreDC(IntPtr dc, int index);

    private readonly Dictionary<string, IntPtr> docs = new Dictionary<string, IntPtr>();
    private bool started;

    public void Prepare(List<PdfSource> pages)
    {
        if (pages == null) return;
        foreach (PdfSource src in pages)
        {
            if (src == null) continue;
            if (!started) { FPDF_InitLibrary(); started = true; }
            IntPtr doc;
            if (!docs.TryGetValue(src.path, out doc))
            {
                doc = FPDF_LoadDocument(Encoding.UTF8.GetBytes(src.path + (char)0), IntPtr.Zero);
                if (doc == IntPtr.Zero) throw new InvalidDataException("无法打开 PDF，请检查文件或选择作为图片打印。");
                docs.Add(src.path, doc);
            }
            if (src.page < 1 || src.page > FPDF_GetPageCount(doc)) throw new InvalidDataException("PDF 页码已变化，请重新添加。");
        }
    }

    public void Draw(Graphics graphics, PdfSource src, string scale)
    {
        IntPtr page = FPDF_LoadPage(docs[src.path], src.page - 1);
        if (page == IntPtr.Zero) throw new InvalidDataException("无法读取 PDF 第 " + src.page + " 页。");
        try
        {
            float w = FPDF_GetPageWidthF(page), h = FPDF_GetPageHeightF(page);
            if (!(w > 0 && h > 0)) throw new InvalidDataException("PDF 尺寸无效。");
            IntPtr dc = graphics.GetHdc();
            try
            {
                // 用驱动返回的可打印像素范围和横纵 DPI，避免把非方形像素当成正方形。
                int width = GetDeviceCaps(dc, 8), height = GetDeviceCaps(dc, 10);
                double px = w * GetDeviceCaps(dc, 88) / 72.0, py = h * GetDeviceCaps(dc, 90) / 72.0;
                if (width <= 0 || height <= 0 || px <= 0 || py <= 0) throw new InvalidOperationException("打印机未返回可用纸张尺寸。");
                double k = scale == "actual" ? 1 : scale == "fill" ? Math.Max(width/px, height/py) : Math.Min(width/px, height/py);
                int x = Math.Max(1, checked((int)Math.Round(px*k))), y = Math.Max(1, checked((int)Math.Round(py*k)));
                int saved = SaveDC(dc);
                try
                {
                    // FPDF_ANNOT | FPDF_PRINTING，沿用 PDFium 的 Windows EMF 输出。
                    if (FPDF_RenderPage(dc, page, (width-x)/2, (height-y)/2, x, y, 0, 0x801) == 0)
                        throw new InvalidOperationException("PDF 原生打印失败，请先核对已出纸页数。");
                }
                finally { if (saved != 0) RestoreDC(dc, saved); }
            }
            finally { graphics.ReleaseHdc(dc); }
        }
        finally { FPDF_ClosePage(page); }
    }

    public void Dispose()
    {
        foreach (IntPtr doc in docs.Values) FPDF_CloseDocument(doc);
        if (started) FPDF_DestroyLibrary();
    }
}

internal sealed class JobConfig
{
    public string printer { get; set; }
    public string paper { get; set; }
    public bool landscape { get; set; }
    public bool color { get; set; }
    public string duplex { get; set; }
    public int copies { get; set; }
    public List<PdfSource> pdfPages { get; set; }
    public List<string> images { get; set; }
    public bool? collate { get; set; }
    public List<int> pageOrder { get; set; }
    public List<bool> orientations { get; set; }
    public string scale { get; set; }
    public List<float> widthsPt { get; set; }
    public string devmodeFile { get; set; }
    public string outputFile { get; set; }
}

internal static class PrintJob
{
    [STAThread]
    private static int Main(string[] args)
    {
        // 备用转换入口不读取打印配置、不初始化打印机或 PDFium。
        if (args.Length > 0 && args[0] == "--office")
            return OfficeConv.Run(new List<string>(args).GetRange(1, args.Length - 1).ToArray());
        if (args.Length < 1 || !File.Exists(args[0]))
        {
            Console.Error.WriteLine("缺少打印任务配置。");
            return 2;
        }

        JobConfig cfg;
        try
        {
            var json = File.ReadAllText(args[0], Encoding.UTF8);
            cfg = new JavaScriptSerializer().Deserialize<JobConfig>(json);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("配置解析失败：" + ex.Message);
            return 3;
        }

        if (cfg == null || cfg.images == null || cfg.images.Count == 0)
        {
            Console.Error.WriteLine("任务没有页面图像。");
            return 4;
        }

        try
        {
            using (var pdf = new PdfPrinter())
            using (var doc = new PrintDocument())
            {
                if (cfg.pdfPages != null && cfg.pdfPages.Count != cfg.images.Count) throw new InvalidDataException("PDF 页序不匹配。");
                pdf.Prepare(cfg.pdfPages);
                doc.PrintController = new StandardPrintController();
                doc.PrinterSettings.PrinterName = cfg.printer;
                if (!doc.PrinterSettings.IsValid)
                {
                    Console.Error.WriteLine("打印机无效：" + cfg.printer);
                    return 5;
                }

                // 逐份/逐张顺序由程序自己排好，不再依赖驱动对 Copies/Collate 的实现。
                doc.PrinterSettings.Copies = 1;
                doc.PrinterSettings.Collate = false;
                if (!string.IsNullOrWhiteSpace(cfg.outputFile))
                {
                    doc.PrinterSettings.PrintToFile = true;
                    doc.PrinterSettings.PrintFileName = cfg.outputFile;
                }

                if (string.Equals(cfg.duplex, "shortEdge", StringComparison.OrdinalIgnoreCase))
                    doc.PrinterSettings.Duplex = Duplex.Horizontal;
                else if (string.Equals(cfg.duplex, "longEdge", StringComparison.OrdinalIgnoreCase))
                    doc.PrinterSettings.Duplex = Duplex.Vertical;
                else
                    doc.PrinterSettings.Duplex = Duplex.Simplex;

                // 驱动首选项里保存的完整 DEVMODE（媒体类型、质量、双面等）优先。
                bool hasDevmode = false;
                if (!string.IsNullOrWhiteSpace(cfg.devmodeFile) && File.Exists(cfg.devmodeFile))
                {
                    try
                    {
                        byte[] bytes = File.ReadAllBytes(cfg.devmodeFile);
                        IntPtr h = Marshal.AllocHGlobal(bytes.Length);
                        try
                        {
                            Marshal.Copy(bytes, 0, h, bytes.Length);
                            doc.PrinterSettings.SetHdevmode(h);
                        }
                        finally
                        {
                            Marshal.FreeHGlobal(h);
                        }
                        hasDevmode = true;
                    }
                    catch (Exception ex)
                    {
                        Console.Error.WriteLine("devmode: " + ex.Message);
                    }
                }

                if (!hasDevmode)
                {
                    var paper = FindPaper(doc.PrinterSettings, cfg.paper, cfg.landscape);
                    doc.DefaultPageSettings.PaperSize = paper;
                    doc.DefaultPageSettings.Landscape = cfg.landscape;
                    doc.DefaultPageSettings.Color = cfg.color;
                }
                doc.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);
                // SetHdevmode 会把份数和逐份标志重置为 DEVMODE 里的值，这里重新固定为单份。
                doc.PrinterSettings.Copies = 1;
                doc.PrinterSettings.Collate = false;

                List<int> pageOrder = cfg.pageOrder != null && cfg.pageOrder.Count > 0
                    ? cfg.pageOrder
                    : BuildFallbackOrder(cfg);
                if (pageOrder.Count == 0)
                {
                    Console.Error.WriteLine("任务没有可打印的页面。");
                    return 4;
                }

                int orientationIndex = 0;
                doc.QueryPageSettings += (sender, e) =>
                {
                    bool landscape = cfg.landscape;
                    if (cfg.orientations != null && cfg.orientations.Count > 0)
                        landscape = cfg.orientations[Math.Min(orientationIndex, cfg.orientations.Count - 1)];
                    e.PageSettings.Landscape = landscape;
                    orientationIndex += 1;
                };

                int index = 0;
                Image loadedImage = null;
                int loadedIndex = -1;
                doc.PrintPage += (sender, e) =>
                {
                    int imageIndex = pageOrder[Math.Min(index, pageOrder.Count - 1)];
                    if (imageIndex >= 0 && cfg.pdfPages != null && cfg.pdfPages[imageIndex] != null)
                        pdf.Draw(e.Graphics, cfg.pdfPages[imageIndex], cfg.scale);
                    else if (imageIndex >= 0 && imageIndex < cfg.images.Count)
                    {
                        if (loadedImage == null || loadedIndex != imageIndex)
                        {
                            if (loadedImage != null) loadedImage.Dispose();
                            loadedImage = Image.FromFile(cfg.images[imageIndex]);
                            loadedIndex = imageIndex;
                        }
                        float widthPt = cfg.widthsPt != null && imageIndex < cfg.widthsPt.Count ? cfg.widthsPt[imageIndex] : 0;
                        RectangleF target = ImageBounds(e.Graphics.VisibleClipBounds, loadedImage.Size, cfg.scale, widthPt);
                        float targetWidth = target.Width * e.Graphics.DpiX / 100f;
                        float targetHeight = target.Height * e.Graphics.DpiY / 100f;
                        float sx = targetWidth / Math.Max(1, loadedImage.Width);
                        float sy = targetHeight / Math.Max(1, loadedImage.Height);
                        bool nearOneToOne = sx > 0.92f && sx < 1.08f && sy > 0.92f && sy < 1.08f;
                        e.Graphics.InterpolationMode = nearOneToOne
                            ? InterpolationMode.NearestNeighbor
                            : InterpolationMode.HighQualityBilinear;
                        e.Graphics.PixelOffsetMode = nearOneToOne ? PixelOffsetMode.HighSpeed : PixelOffsetMode.HighQuality;
                        e.Graphics.SmoothingMode = SmoothingMode.None;
                        e.Graphics.CompositingMode = CompositingMode.SourceCopy;
                        e.Graphics.CompositingQuality = CompositingQuality.HighSpeed;
                        e.Graphics.DrawImage(loadedImage, target);
                    }
                    index += 1;
                    e.HasMorePages = index < pageOrder.Count;
                };

                try
                {
                    doc.Print();
                }
                finally
                {
                    if (loadedImage != null)
                    {
                        loadedImage.Dispose();
                        loadedImage = null;
                    }
                }
            }
            Console.WriteLine("{\"ok\":true}");
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            return 6;
        }
    }

    // Print graphics use hundredths of an inch. The clip excludes hardware margins.
    internal static RectangleF ImageBounds(RectangleF area, Size image, string scale, float widthPt)
    {
        float sx = area.Width / image.Width;
        float sy = area.Height / image.Height;
        float factor = scale == "fill" ? Math.Max(sx, sy) : Math.Min(sx, sy);
        if (scale == "actual" && widthPt > 0) factor = widthPt * 100f / 72f / image.Width;
        float width = image.Width * factor;
        float height = image.Height * factor;
        return new RectangleF(area.Left + (area.Width - width) / 2, area.Top + (area.Height - height) / 2, width, height);
    }

    private static PaperSize FindPaper(PrinterSettings settings, string name, bool landscape)
    {
        string wanted = string.IsNullOrWhiteSpace(name) ? "A4" : name.Trim().ToUpperInvariant();
        string[] aliases;
        switch (wanted)
        {
            case "5寸": aliases = new[] { "5寸", "3.5 X 5", "9 X 13" }; break;
            case "6寸": aliases = new[] { "6寸", "4 X 6", "10 X 15" }; break;
            case "7寸": aliases = new[] { "7寸", "5 X 7", "13 X 18" }; break;
            case "8寸": aliases = new[] { "8寸", "6 X 8", "15 X 20" }; break;
            default: aliases = new[] { wanted }; break;
        }
        foreach (PaperSize paper in settings.PaperSizes)
        {
            // B5 uses JIS dimensions. Some drivers list both ISO B5 and JIS B5.
            if (wanted == "B5")
            {
                if (Math.Abs(paper.Width - 717) <= 8 && Math.Abs(paper.Height - 1012) <= 8) return paper;
                continue;
            }
            if (paper.PaperName == null) continue;
            string paperName = paper.PaperName.ToUpperInvariant();
            foreach (string alias in aliases)
            {
                if (paperName.Contains(alias)) return paper;
            }
        }

        // Exact fallbacks in hundredths of an inch.
        switch (wanted)
        {
            case "A3": return new PaperSize("A3", 1169, 1654);
            case "B5": return new PaperSize("B5", 717, 1012);
            case "A5": return new PaperSize("A5", 583, 827);
            case "5寸": return new PaperSize("9x13cm", 350, 500);
            case "6寸": return new PaperSize("10x15cm", 400, 600);
            case "7寸": return new PaperSize("13x18cm", 500, 700);
            case "8寸": return new PaperSize("15x20cm", 600, 800);
            case "LETTER": return new PaperSize("Letter", 850, 1100);
            default: return new PaperSize("A4", 827, 1169);
        }
    }

    private static List<int> BuildFallbackOrder(JobConfig cfg)
    {
        int pages = cfg.images == null ? 0 : cfg.images.Count;
        int copies = Math.Max(1, Math.Min(99, cfg.copies));
        bool collate = cfg.collate ?? true;
        bool duplex = !string.IsNullOrWhiteSpace(cfg.duplex)
            && !string.Equals(cfg.duplex, "simplex", StringComparison.OrdinalIgnoreCase);
        var order = new List<int>();
        if (collate)
        {
            for (int copy = 0; copy < copies; copy += 1)
            {
                for (int page = 0; page < pages; page += 1) order.Add(page);
                if (duplex && pages % 2 == 1 && copy < copies - 1) order.Add(-1);
            }
        }
        else if (duplex)
        {
            for (int front = 0; front < pages; front += 2)
            {
                for (int copy = 0; copy < copies; copy += 1)
                {
                    order.Add(front);
                    if (front + 1 < pages) order.Add(front + 1);
                    else if (copy < copies - 1) order.Add(-1);
                }
            }
        }
        else
        {
            for (int page = 0; page < pages; page += 1)
                for (int copy = 0; copy < copies; copy += 1) order.Add(page);
        }
        return order;
    }
}
