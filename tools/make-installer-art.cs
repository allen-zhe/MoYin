using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;

// 生成 NSIS 安装向导用的位图（24 位 BMP，无压缩）。
// 用法：MoPrint.MakeArt.exe <输出目录>
internal static class MakeInstallerArt
{
    private static readonly Color OrangeA = Color.FromArgb(246, 168, 84);
    private static readonly Color OrangeB = Color.FromArgb(222, 110, 30);
    private static readonly Color Cream = Color.FromArgb(250, 246, 240);
    private static readonly Color Ink = Color.FromArgb(46, 38, 30);

    private static int Main(string[] args)
    {
        string outDir = args.Length > 0 ? args[0] : ".";
        Directory.CreateDirectory(outDir);
        Header(Path.Combine(outDir, "installerHeader.bmp"));
        Sidebar(Path.Combine(outDir, "installerSidebar.bmp"));
        Sidebar(Path.Combine(outDir, "uninstallerSidebar.bmp"), true);
        Console.WriteLine("art generated");
        return 0;
    }

    private static Graphics Open(Bitmap bmp)
    {
        var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        return g;
    }

    private static LinearGradientBrush Grad(Rectangle rect, Color a, Color b, float angle)
    {
        return new LinearGradientBrush(rect, a, b, angle);
    }

    private static void DocGlyph(Graphics g, int x, int y, int size, Color paper, Color fold, Color line)
    {
        int w = size;
        int h = size;
        using (var body = new SolidBrush(paper))
        {
            g.FillRectangle(body, x, y, w, h);
        }
        using (var pen = new Pen(line, 2))
        {
            g.DrawRectangle(pen, x, y, w, h);
            int lx = x + size / 5;
            int ly = y + size / 2;
            g.DrawLine(pen, lx, ly, x + w - size / 5, ly);
            g.DrawLine(pen, lx, ly + size / 6, x + w - size / 4, ly + size / 6);
        }
        using (var f = new SolidBrush(fold))
        {
            g.FillPolygon(f, new[]
            {
                new Point(x + w - size / 3, y),
                new Point(x + w, y + size / 3),
                new Point(x + w - size / 3, y + size / 3),
            });
        }
    }

    private static void Header(string file)
    {
        using (var bmp = new Bitmap(150, 57))
        {
            using (var g = Open(bmp))
            {
                g.Clear(OrangeB);
                using (var brush = Grad(new Rectangle(0, 0, 150, 57), OrangeA, OrangeB, 18))
                {
                    g.FillRectangle(brush, 0, 0, 150, 57);
                }
                using (var glow = new SolidBrush(Color.FromArgb(30, 255, 255, 255)))
                {
                    g.FillEllipse(glow, 108, -18, 70, 70);
                }
                DocGlyph(g, 14, 14, 29, Color.FromArgb(255, 255, 252), Color.FromArgb(255, 214, 168), Color.FromArgb(180, 90, 24));
                using (var f = new Font("Microsoft YaHei", 13, FontStyle.Bold))
                using (var b = new SolidBrush(Color.White))
                {
                    g.DrawString("墨印", f, b, 50, 10);
                }
                using (var f2 = new Font("Segoe UI", 7))
                using (var b2 = new SolidBrush(Color.FromArgb(255, 255, 255)))
                {
                    g.DrawString("MoPrint Setup", f2, b2, 51, 32);
                }
            }
            bmp.Save(file, ImageFormat.Bmp);
        }
    }

    private static void Sidebar(string file, bool plain = false)
    {
        using (var bmp = new Bitmap(164, 314))
        {
            using (var g = Open(bmp))
            {
                g.Clear(Cream);
                using (var brush = Grad(new Rectangle(0, 0, 164, 118), OrangeA, OrangeB, 70))
                {
                    g.FillRectangle(brush, 0, 0, 164, 118);
                }
                using (var glow = new SolidBrush(Color.FromArgb(34, 255, 255, 255)))
                {
                    g.FillEllipse(glow, -30, 50, 150, 150);
                }
                DocGlyph(g, 26, 26, 52, Color.FromArgb(255, 255, 252), Color.FromArgb(255, 214, 168), Color.FromArgb(176, 90, 26));

                using (var f = new Font("Microsoft YaHei", 17, FontStyle.Bold))
                using (var b = new SolidBrush(Color.White))
                {
                    g.DrawString("墨印", f, b, 92, 38);
                }
                using (var f2 = new Font("Segoe UI", 8))
                using (var b2 = new SolidBrush(Color.FromArgb(255, 245, 230)))
                {
                    g.DrawString("MoPrint", f2, b2, 94, 70);
                }

                using (var f3 = new Font("Microsoft YaHei", 11))
                using (var b3 = new SolidBrush(Ink))
                {
                    g.DrawString(plain ? "卸载墨印" : "本地打印工作台", f3, b3, 22, 150);
                }
                using (var f4 = new Font("Microsoft YaHei", 8))
                using (var b4 = new SolidBrush(Color.FromArgb(140, 128, 112)))
                {
                    g.DrawString("文件 · 打印 · 计费 · 标签", f4, b4, 22, 178);
                    g.DrawString("AGPL-3.0-or-later", f4, b4, 22, 196);
                }
                using (var pen = new Pen(Color.FromArgb(232, 220, 204), 1))
                {
                    g.DrawLine(pen, 22, 222, 142, 222);
                }
                using (var f5 = new Font("Microsoft YaHei", 8))
                using (var b5 = new SolidBrush(Color.FromArgb(150, 138, 122)))
                {
                    g.DrawString("数据全部保存在本机", f5, b5, 22, 234);
                    g.DrawString("不经过互联网", f5, b5, 22, 250);
                }
            }
            bmp.Save(file, ImageFormat.Bmp);
        }
    }
}
