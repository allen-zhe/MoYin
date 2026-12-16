using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;

// 生成 NSIS 安装向导用的位图（24 位 BMP，无压缩）。
// 用法：MoPrint.MakeArt.exe <输出目录> [版本号]
internal static class MakeInstallerArt
{
    private static readonly Color OrangeA = Color.FromArgb(255, 193, 101);
    private static readonly Color OrangeB = Color.FromArgb(235, 125, 36);
    private static readonly Color OrangeDeep = Color.FromArgb(188, 88, 18);
    private static readonly Color Ink = Color.FromArgb(26, 22, 19);
    private static readonly Color InkSoft = Color.FromArgb(49, 37, 28);
    private static readonly Color WarmWhite = Color.FromArgb(255, 249, 241);
    private static readonly Color WarmMuted = Color.FromArgb(239, 221, 200);

    private static int Main(string[] args)
    {
        string outDir = args.Length > 0 ? args[0] : ".";
        string version = args.Length > 1 ? args[1].Trim() : "";
        Directory.CreateDirectory(outDir);
        Header(Path.Combine(outDir, "installerHeader.bmp"));
        Sidebar(Path.Combine(outDir, "installerSidebar.bmp"), version, false);
        Sidebar(Path.Combine(outDir, "uninstallerSidebar.bmp"), version, true);
        Console.WriteLine("art generated");
        return 0;
    }

    private static Bitmap NewBitmap(int width, int height)
    {
        return new Bitmap(width, height, PixelFormat.Format24bppRgb);
    }

    private static Graphics Open(Bitmap bmp)
    {
        var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        return g;
    }

    private static GraphicsPath RoundRect(float x, float y, float w, float h, float r)
    {
        var path = new GraphicsPath();
        float d = Math.Min(r * 2f, Math.Min(w, h));
        if (d <= 0.1f)
        {
            path.AddRectangle(new RectangleF(x, y, w, h));
            return path;
        }
        path.AddArc(x, y, d, d, 180, 90);
        path.AddArc(x + w - d, y, d, d, 270, 90);
        path.AddArc(x + w - d, y + h - d, d, d, 0, 90);
        path.AddArc(x, y + h - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    private static void FillRound(Graphics g, Brush brush, float x, float y, float w, float h, float r)
    {
        using (var path = RoundRect(x, y, w, h, r)) g.FillPath(brush, path);
    }

    private static LinearGradientBrush OrangeBrush(RectangleF rect, float angle)
    {
        return new LinearGradientBrush(rect, OrangeA, OrangeB, angle);
    }

    private static void SoftGlow(Graphics g, float cx, float cy, float radius, Color color, int layers)
    {
        for (int i = layers; i >= 1; i--)
        {
            float r = radius * i / layers;
            int alpha = Math.Max(1, color.A * (layers - i + 1) / layers);
            using (var brush = new SolidBrush(Color.FromArgb(alpha, color.R, color.G, color.B)))
            {
                g.FillEllipse(brush, cx - r, cy - r, r * 2f, r * 2f);
            }
        }
    }

    private static void DocGlyph(Graphics g, float x, float y, float size, Color paper, Color fold, Color line)
    {
        float w = size;
        float h = size * 0.92f;
        float corner = size * 0.27f;
        using (var path = new GraphicsPath())
        {
            path.AddLines(new[]
            {
                new PointF(x + 2, y),
                new PointF(x + w - corner, y),
                new PointF(x + w, y + corner),
                new PointF(x + w, y + h - 2),
                new PointF(x + w - 2, y + h),
                new PointF(x + 2, y + h),
                new PointF(x, y + h - 2),
                new PointF(x, y + 2),
            });
            path.CloseFigure();
            using (var brush = new SolidBrush(paper)) g.FillPath(brush, path);
        }
        using (var brush = new SolidBrush(fold))
        {
            g.FillPolygon(brush, new[]
            {
                new PointF(x + w - corner, y),
                new PointF(x + w, y + corner),
                new PointF(x + w - corner, y + corner),
            });
        }
        using (var pen = new Pen(line, Math.Max(1f, size * 0.085f)))
        {
            pen.StartCap = LineCap.Round;
            pen.EndCap = LineCap.Round;
            float lx = x + size * 0.21f;
            float rx = x + w - size * 0.21f;
            g.DrawLine(pen, lx, y + h * 0.52f, rx, y + h * 0.52f);
            g.DrawLine(pen, lx, y + h * 0.70f, rx - size * 0.18f, y + h * 0.70f);
        }
    }

    private static void Header(string file)
    {
        using (var bmp = NewBitmap(150, 57))
        using (var g = Open(bmp))
        {
            g.Clear(Color.White);
            SoftGlow(g, 138, 4, 34, Color.FromArgb(34, 255, 176, 84), 4);
            using (var ring = new Pen(Color.FromArgb(34, 232, 125, 36), 1))
            {
                g.DrawEllipse(ring, 108, -18, 54, 54);
                g.DrawEllipse(ring, 119, -7, 32, 32);
            }

            using (var brush = OrangeBrush(new RectangleF(12, 14, 28, 28), 35f))
                FillRound(g, brush, 12, 14, 28, 28, 9);
            DocGlyph(g, 19, 20, 14.5f, Color.White, Color.FromArgb(255, 222, 178), OrangeDeep);

            using (var ink = new SolidBrush(Color.FromArgb(38, 31, 25)))
            using (var font = new Font("Microsoft YaHei UI", 12f, FontStyle.Bold, GraphicsUnit.Point))
            {
                g.DrawString("墨印", font, ink, 47, 7);
            }
            using (var accent = new SolidBrush(Color.FromArgb(190, 100, 28)))
            using (var font = new Font("Segoe UI", 7f, FontStyle.Bold, GraphicsUnit.Point))
            {
                g.DrawString("MoPrint", font, accent, 48, 29);
            }

            using (var line = new Pen(Color.FromArgb(235, 225, 213), 1))
            {
                g.DrawLine(line, 12, 53, 138, 53);
            }
            bmp.Save(file, ImageFormat.Bmp);
        }
    }

    private static void Sidebar(string file, string version, bool uninstall)
    {
        using (var bmp = NewBitmap(164, 314))
        using (var g = Open(bmp))
        {
            var bounds = new Rectangle(0, 0, 164, 314);
            using (var bg = new LinearGradientBrush(bounds, Ink, InkSoft, 62f))
                g.FillRectangle(bg, bounds);

            SoftGlow(g, 158, 4, 82, Color.FromArgb(56, 255, 168, 76), 5);
            SoftGlow(g, -6, 310, 64, Color.FromArgb(28, 255, 152, 64), 4);
            using (var ring = new Pen(Color.FromArgb(26, 255, 216, 160), 1))
            {
                g.DrawEllipse(ring, 102, -34, 118, 118);
                g.DrawEllipse(ring, 116, -20, 90, 90);
            }
            using (var ring = new Pen(Color.FromArgb(18, 255, 255, 255), 1))
            {
                g.DrawEllipse(ring, -52, 236, 122, 122);
            }

            using (var brush = OrangeBrush(new RectangleF(18, 20, 36, 36), 35f))
                FillRound(g, brush, 18, 20, 36, 36, 11);
            DocGlyph(g, 27, 27, 19.5f, Color.White, Color.FromArgb(255, 222, 178), OrangeDeep);

            using (var brush = new SolidBrush(WarmWhite))
            using (var font = new Font("Microsoft YaHei UI", 15.5f, FontStyle.Bold, GraphicsUnit.Point))
            {
                g.DrawString("墨印", font, brush, 60, 14);
            }
            using (var brush = new SolidBrush(Color.FromArgb(255, 192, 112)))
            using (var font = new Font("Segoe UI", 7.2f, FontStyle.Bold, GraphicsUnit.Point))
            {
                g.DrawString("MoPrint", font, brush, 61, 40);
            }

            using (var line = new Pen(Color.FromArgb(42, 255, 255, 255), 1))
            {
                g.DrawLine(line, 18, 73, 146, 73);
            }

            string title = uninstall ? "卸载\n墨印" : "本地打印\n工作台";
            string subtitle = uninstall ? "移除程序，保留数据" : "为打印店打造的本地工作台";
            using (var brush = new SolidBrush(WarmWhite))
            using (var font = new Font("Microsoft YaHei UI", 16.5f, FontStyle.Bold, GraphicsUnit.Point))
            {
                g.DrawString(title, font, brush, 18, 85);
            }
            using (var brush = new SolidBrush(Color.FromArgb(255, 201, 132)))
            using (var font = new Font("Microsoft YaHei UI", 7.4f, FontStyle.Regular, GraphicsUnit.Point))
            {
                g.DrawString(subtitle, font, brush, 18, 151);
            }

            string[] features = uninstall
                ? new[]
                {
                    "移除程序文件与快捷方式",
                    "保留订单、设置与文件",
                    "不会删除您的本地数据",
                }
                : new[]
                {
                    "PDF / 图片 / Office 打印",
                    "手机下单与规格核对",
                    "阶梯计价 / 标签 / 统计",
                    "数据只保存在本机",
                };
            using (var brush = new SolidBrush(Color.FromArgb(236, 222, 205)))
            using (var font = new Font("Microsoft YaHei UI", 7.3f, FontStyle.Regular, GraphicsUnit.Point))
            {
                for (int i = 0; i < features.Length; i++)
                {
                    float y = 174f + i * 15.5f;
                    using (var dot = new SolidBrush(Color.FromArgb(255, 175, 89)))
                        g.FillEllipse(dot, 19f, y + 5f, 4.2f, 4.2f);
                    g.DrawString(features[i], font, brush, 28f, y);
                }
            }

            using (var line = new Pen(Color.FromArgb(34, 255, 255, 255), 1))
            {
                g.DrawLine(line, 18, 247, 146, 247);
            }

            string badge = uninstall ? "卸载向导" : (string.IsNullOrEmpty(version) ? "Setup" : "v" + version.TrimStart('v', 'V'));
            using (var badgeBrush = new SolidBrush(Color.FromArgb(255, 184, 86)))
            using (var badgePath = RoundRect(18, 260, uninstall ? 55 : 45, 18, 9))
            {
                g.FillPath(badgeBrush, badgePath);
                using (var textBrush = new SolidBrush(Color.FromArgb(31, 24, 18)))
                using (var font = new Font("Microsoft YaHei UI", 6.8f, FontStyle.Bold, GraphicsUnit.Point))
                {
                    g.DrawString(badge, font, textBrush, 25, 263);
                }
            }
            using (var ink = new SolidBrush(Color.FromArgb(170, 148, 126)))
            using (var font = new Font("Segoe UI", 6.5f, FontStyle.Regular, GraphicsUnit.Point))
            {
                g.DrawString("AGPL-3.0-or-later", font, ink, 78, 262);
                g.DrawString("Windows x64", font, ink, 78, 273);
            }
            bmp.Save(file, ImageFormat.Bmp);
        }
    }
}
