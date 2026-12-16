using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace MoPrintInstaller
{
    internal enum InstallerPage
    {
        Welcome,
        License,
        Options,
        Progress,
        Finish,
        Error,
        UninstallConfirm,
        UninstallProgress,
        UninstallFinish
    }

    internal enum InstallMode
    {
        CurrentUser,
        AllUsers
    }

    internal enum ButtonKind
    {
        Primary,
        Secondary,
        Destructive
    }

    internal sealed class LaunchOptions
    {
        public string SetupPath;
        public string Version;
        public string ExecutableName;
        public bool Uninstall;
        public string InstallDir;
        public string Mode;
        public string PreviewDir;
        public bool IgnoreInstalled;

        public static LaunchOptions Parse(string[] args)
        {
            LaunchOptions options = new LaunchOptions();
            options.SetupPath = "";
            options.InstallDir = "";
            options.Mode = "";
            options.Version = BuildInfo.Version;
            options.ExecutableName = "墨印.exe";
            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i];
                if (arg == "--setup" && i + 1 < args.Length) options.SetupPath = args[++i];
                else if (arg == "--version" && i + 1 < args.Length) options.Version = args[++i];
                else if (arg == "--exe" && i + 1 < args.Length) options.ExecutableName = args[++i];
                else if (arg == "--uninstall") options.Uninstall = true;
                else if (arg == "--install-dir" && i + 1 < args.Length) options.InstallDir = args[++i];
                else if (arg == "--mode" && i + 1 < args.Length) options.Mode = args[++i];
                else if (arg == "--preview" && i + 1 < args.Length) options.PreviewDir = args[++i];
                else if (arg == "--ignore-installed") options.IgnoreInstalled = true;
            }
            return options;
        }
    }

    internal sealed class PreviousInstall
    {
        public string DisplayName;
        public string Version;
        public string Path;
        public bool AllUsers;
    }

    internal static class Theme
    {
        public static readonly Color WindowTop = Color.FromArgb(244, 247, 250);
        public static readonly Color WindowBottom = Color.FromArgb(226, 233, 241);
        public static readonly Color TextPrimary = Color.FromArgb(29, 29, 31);
        public static readonly Color TextSecondary = Color.FromArgb(104, 106, 111);
        public static readonly Color TextTertiary = Color.FromArgb(142, 145, 151);
        public static readonly Color Accent = Color.FromArgb(61, 116, 163);
        public static readonly Color AccentHover = Color.FromArgb(51, 101, 143);
        public static readonly Color AccentPressed = Color.FromArgb(42, 85, 121);
        public static readonly Color AccentSoft = Color.FromArgb(228, 238, 247);
        public static readonly Color Success = Color.FromArgb(82, 141, 108);
        public static readonly Color Danger = Color.FromArgb(177, 83, 75);
        public static readonly Color PanelBorder = Color.FromArgb(55, 255, 255, 255);
        public static readonly Color ControlBorder = Color.FromArgb(38, 30, 40, 55);
    }

    internal static class Fonts
    {
        public static FontFamily Display;
        public static FontFamily Text;

        public static void Init()
        {
            if (Display != null) return;
            InstalledFontCollection collection = new InstalledFontCollection();
            HashSet<string> installed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (FontFamily family in collection.Families) installed.Add(family.Name);
            Display = Pick(installed, new string[] { "SF Pro Display", "PingFang SC", "Segoe UI Variable Display", "Microsoft YaHei UI", "Segoe UI", "Arial" });
            Text = Pick(installed, new string[] { "SF Pro Text", "PingFang SC", "Segoe UI Variable Text", "Microsoft YaHei UI", "Segoe UI", "Arial" });
        }

        private static FontFamily Pick(HashSet<string> installed, string[] names)
        {
            for (int i = 0; i < names.Length; i++)
            {
                if (installed.Contains(names[i])) return new FontFamily(names[i]);
            }
            return SystemFonts.DefaultFont.FontFamily;
        }
    }

    internal static class Ui
    {
        public static GraphicsPath RoundRect(RectangleF rect, float radius)
        {
            float rad = Math.Min(radius, Math.Min(rect.Width, rect.Height) / 2f);
            GraphicsPath path = new GraphicsPath();
            if (rad <= 0.5f)
            {
                path.AddRectangle(rect);
                return path;
            }
            float diameter = rad * 2f;
            path.AddArc(rect.X, rect.Y, diameter, diameter, 180, 90);
            path.AddArc(rect.Right - diameter, rect.Y, diameter, diameter, 270, 90);
            path.AddArc(rect.Right - diameter, rect.Bottom - diameter, diameter, diameter, 0, 90);
            path.AddArc(rect.X, rect.Bottom - diameter, diameter, diameter, 90, 90);
            path.CloseFigure();
            return path;
        }

        public static void FillRound(Graphics g, RectangleF rect, float radius, Brush brush)
        {
            using (GraphicsPath path = RoundRect(rect, radius))
            {
                g.FillPath(brush, path);
            }
        }

        public static void DrawRound(Graphics g, RectangleF rect, float radius, Pen pen)
        {
            using (GraphicsPath path = RoundRect(rect, radius))
            {
                g.DrawPath(pen, path);
            }
        }

        public static Color Blend(Color a, Color b, double amount)
        {
            double t = Math.Max(0.0, Math.Min(1.0, amount));
            return Color.FromArgb(
                (int)Math.Round(a.A + (b.A - a.A) * t),
                (int)Math.Round(a.R + (b.R - a.R) * t),
                (int)Math.Round(a.G + (b.G - a.G) * t),
                (int)Math.Round(a.B + (b.B - a.B) * t));
        }

        public static string FormatSize(long bytes)
        {
            if (bytes <= 0) return "未知大小";
            double mb = bytes / 1048576.0;
            if (mb >= 100) return Math.Round(mb).ToString("0") + " MB";
            return mb.ToString("0.#") + " MB";
        }
    }

    internal sealed class HitTarget
    {
        public string Id;
        public RectangleF Bounds;
        public Action Click;
        public bool Enabled;
    }

    internal sealed class LicensePane : Control
    {
        private enum BlockStyle
        {
            Body,
            Heading,
            Title
        }

        private sealed class Block
        {
            public string Text;
            public BlockStyle Style;
        }

        private sealed class BlockLayout
        {
            public Block Block;
            public float Y;
            public float Height;
            public Font Font;
            public Color Color;
        }

        private readonly List<Block> _blocks = new List<Block>();
        private readonly List<BlockLayout> _layout = new List<BlockLayout>();
        private readonly float _scale;
        private readonly Font _titleFont;
        private readonly Font _headingFont;
        private readonly Font _bodyFont;
        private readonly StringFormat _format;
        private float _contentHeight;
        private float _scroll;
        private bool _dragging;
        private float _dragStartY;
        private float _dragStartScroll;

        private const float PadX = 24f;
        private const float PadTop = 22f;
        private const float PadBottom = 24f;
        private const float ScrollReserve = 22f;

        public LicensePane(string text, float scale)
        {
            _scale = scale;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
            TabStop = true;
            _titleFont = new Font(Fonts.Text, 21f * _scale, FontStyle.Bold, GraphicsUnit.Pixel);
            _headingFont = new Font(Fonts.Text, 14.5f * _scale, FontStyle.Bold, GraphicsUnit.Pixel);
            _bodyFont = new Font(Fonts.Text, 13f * _scale, FontStyle.Regular, GraphicsUnit.Pixel);
            _format = (StringFormat)StringFormat.GenericTypographic.Clone();
            _format.Alignment = StringAlignment.Near;
            _format.LineAlignment = StringAlignment.Near;
            _format.Trimming = StringTrimming.None;
            _format.HotkeyPrefix = HotkeyPrefix.None;
            _format.FormatFlags = StringFormatFlags.NoClip;
            Parse(text);
            UpdateRegion();
        }

        public void ScrollBy(float delta)
        {
            ScrollTo(_scroll + delta);
        }

        private void Parse(string text)
        {
            _blocks.Clear();
            if (string.IsNullOrEmpty(text)) return;
            string[] lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                string line = lines[i].Trim();
                if (line.Length == 0) continue;
                Block block = new Block();
                if (line.StartsWith("## "))
                {
                    block.Style = BlockStyle.Heading;
                    block.Text = line.Substring(3);
                }
                else if (line.StartsWith("# "))
                {
                    block.Style = BlockStyle.Title;
                    block.Text = line.Substring(2);
                }
                else
                {
                    block.Style = BlockStyle.Body;
                    block.Text = line;
                }
                _blocks.Add(block);
            }
        }

        private void UpdateRegion()
        {
            if (Width <= 0 || Height <= 0) return;
            using (GraphicsPath path = Ui.RoundRect(new RectangleF(0, 0, Width, Height), 20f * _scale))
            {
                Region old = Region;
                Region = new Region(path);
                if (old != null) old.Dispose();
            }
        }

        private void RecalcLayout()
        {
            _layout.Clear();
            _contentHeight = 0;
            if (Width <= 0 || Height <= 0) return;
            using (Graphics g = CreateGraphics())
            {
                g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
                float textWidth = Math.Max(40f, Width - (PadX * 2f + ScrollReserve) * _scale);
                float y = PadTop * _scale;
                for (int i = 0; i < _blocks.Count; i++)
                {
                    Block block = _blocks[i];
                    Font font;
                    Color color;
                    float gapTop;
                    if (block.Style == BlockStyle.Title)
                    {
                        font = _titleFont;
                        color = Theme.TextPrimary;
                        gapTop = i == 0 ? 0f : 18f * _scale;
                    }
                    else if (block.Style == BlockStyle.Heading)
                    {
                        font = _headingFont;
                        color = Theme.TextPrimary;
                        gapTop = 18f * _scale;
                    }
                    else
                    {
                        font = _bodyFont;
                        color = Theme.TextSecondary;
                        gapTop = i == 0 && block.Style == BlockStyle.Body ? 0f : 11f * _scale;
                    }
                    y += gapTop;
                    SizeF measured = g.MeasureString(block.Text, font, (int)Math.Ceiling(textWidth), _format);
                    BlockLayout layout = new BlockLayout();
                    layout.Block = block;
                    layout.Y = y;
                    layout.Height = measured.Height;
                    layout.Font = font;
                    layout.Color = color;
                    _layout.Add(layout);
                    y += layout.Height;
                }
                _contentHeight = y + PadBottom * _scale;
            }
            float max = MaxScroll;
            if (_scroll > max) _scroll = max;
            if (_scroll < 0f) _scroll = 0f;
        }

        private RectangleF TextViewport
        {
            get
            {
                return new RectangleF(
                    PadX * _scale,
                    PadTop * _scale,
                    Math.Max(20f, Width - (PadX * 2f + ScrollReserve) * _scale),
                    Math.Max(20f, Height - (PadTop + PadBottom) * _scale));
            }
        }

        private float MaxScroll
        {
            get
            {
                float viewport = TextViewport.Height;
                return Math.Max(0f, _contentHeight - PadBottom * _scale - viewport);
            }
        }

        private RectangleF ScrollTrack
        {
            get
            {
                float w = 6f * _scale;
                return new RectangleF(Width - 15f * _scale, PadTop * _scale, w, Math.Max(10f, Height - (PadTop + PadBottom) * _scale));
            }
        }

        private float ThumbHeight
        {
            get
            {
                float track = ScrollTrack.Height;
                float viewport = TextViewport.Height;
                if (_contentHeight <= 0f) return track;
                return Math.Max(34f * _scale, track * (viewport / _contentHeight));
            }
        }

        private RectangleF ThumbRect
        {
            get
            {
                RectangleF track = ScrollTrack;
                float max = MaxScroll;
                float thumb = ThumbHeight;
                float t = max <= 0f ? 0f : _scroll / max;
                return new RectangleF(track.X, track.Y + (track.Height - thumb) * t, track.Width, thumb);
            }
        }

        private void ScrollTo(float value)
        {
            float max = MaxScroll;
            float next = Math.Max(0f, Math.Min(max, value));
            if (Math.Abs(next - _scroll) < 0.5f)
            {
                if (max <= 0f) next = 0f;
                else return;
            }
            _scroll = next;
            Invalidate();
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            UpdateRegion();
            RecalcLayout();
            Invalidate();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            RecalcLayout();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;

            RectangleF outer = new RectangleF(0, 0, Width, Height);
            using (GraphicsPath path = Ui.RoundRect(outer, 20f * _scale))
            {
                using (LinearGradientBrush brush = new LinearGradientBrush(outer, Color.FromArgb(206, 255, 255, 255), Color.FromArgb(150, 255, 255, 255), 90f))
                {
                    g.FillPath(brush, path);
                }
                using (Pen pen = new Pen(Color.FromArgb(95, 255, 255, 255), Math.Max(1f, _scale)))
                {
                    g.DrawPath(pen, path);
                }
            }

            RectangleF viewport = TextViewport;
            GraphicsState state = g.Save();
            g.SetClip(viewport, CombineMode.Intersect);
            for (int i = 0; i < _layout.Count; i++)
            {
                BlockLayout layout = _layout[i];
                float y = viewport.Y + layout.Y - _scroll;
                if (y + layout.Height < viewport.Top - 16f * _scale) continue;
                if (y > viewport.Bottom + 4f * _scale) break;
                using (SolidBrush brush = new SolidBrush(layout.Color))
                {
                    g.DrawString(layout.Block.Text, layout.Font, brush, new RectangleF(viewport.X, y, viewport.Width, layout.Height + 4f * _scale), _format);
                }
            }
            g.Restore(state);

            if (MaxScroll > 0f)
            {
                float thumbH = ThumbHeight;
                if (_contentHeight > 0f)
                {
                    RectangleF thumb = ThumbRect;
                    using (SolidBrush brush = new SolidBrush(Color.FromArgb(120, 94, 104, 118)))
                    {
                        Ui.FillRound(g, thumb, thumb.Width / 2f, brush);
                    }
                }
            }
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            base.OnMouseWheel(e);
            ScrollBy(-e.Delta * 0.58f);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            Focus();
            RectangleF thumb = ThumbRect;
            RectangleF track = ScrollTrack;
            RectangleF hit = new RectangleF(track.X - 7f * _scale, track.Y, 20f * _scale, track.Height);
            if (!hit.Contains(e.Location)) return;
            if (thumb.Contains(e.Location))
            {
                _dragging = true;
                _dragStartY = e.Y;
                _dragStartScroll = _scroll;
            }
            else
            {
                float t = (e.Y - track.Y - thumb.Height / 2f) / Math.Max(1f, track.Height - thumb.Height);
                ScrollTo(t * MaxScroll);
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (!_dragging) return;
            RectangleF track = ScrollTrack;
            float travel = Math.Max(1f, track.Height - ThumbHeight);
            float delta = (e.Y - _dragStartY) * (MaxScroll / travel);
            ScrollTo(_dragStartScroll + delta);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            _dragging = false;
        }

        protected override bool IsInputKey(Keys keyData)
        {
            if (keyData == Keys.PageDown || keyData == Keys.PageUp || keyData == Keys.Home || keyData == Keys.End || keyData == Keys.Up || keyData == Keys.Down)
            {
                return true;
            }
            return base.IsInputKey(keyData);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.PageDown) { ScrollBy(TextViewport.Height * 0.85f); e.Handled = true; }
            else if (e.KeyCode == Keys.PageUp) { ScrollBy(-TextViewport.Height * 0.85f); e.Handled = true; }
            else if (e.KeyCode == Keys.Home) { ScrollTo(0f); e.Handled = true; }
            else if (e.KeyCode == Keys.End) { ScrollTo(MaxScroll); e.Handled = true; }
            else if (e.KeyCode == Keys.Down) { ScrollBy(44f * _scale); e.Handled = true; }
            else if (e.KeyCode == Keys.Up) { ScrollBy(-44f * _scale); e.Handled = true; }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                _titleFont.Dispose();
                _headingFont.Dispose();
                _bodyFont.Dispose();
                _format.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    internal sealed class InstallerForm : Form
    {
        private const float WindowWidth = 760f;
        private const float WindowHeight = 576f;
        private const float PageMargin = 48f;
        private const float PageWidth = 664f;
        private const string Homepage = "https://github.com/allen-zhe/MoYin";

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        private readonly LaunchOptions _options;
        private readonly float _scale;
        private readonly Dictionary<string, Font> _fonts = new Dictionary<string, Font>();
        private readonly List<HitTarget> _hits = new List<HitTarget>();
        private readonly LicensePane _licensePane;
        private readonly TextBox _pathBox;
        private readonly Image _icon;
        private readonly System.Windows.Forms.Timer _animTimer;

        private InstallerPage _page;
        private InstallMode _mode;
        private string _installPath;
        private bool _pathAuto;
        private bool _pathError;
        private bool _syncingPath;
        private bool _licenseAgreed;
        private bool _launchApp;
        private bool _installing;
        private PreviousInstall _detected;
        private string _errorText;
        private string _errorOperation;
        private string _statusText;
        private double _progress;
        private bool _progressIndeterminate;
        private long _progressTotal;
        private float _animPhase;
        private string _hoverId;
        private string _pressedId;

        public InstallerForm(LaunchOptions options)
        {
            _options = options;
            _scale = GetSystemScale();
            _icon = LoadEmbeddedImage("MoPrint.InstallerUI.icon.png");
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size((int)Math.Round(WindowWidth * _scale), (int)Math.Round(WindowHeight * _scale));
            Text = options.Uninstall ? "墨印卸载器" : "墨印安装器";
            BackColor = Theme.WindowBottom;
            DoubleBuffered = true;
            KeyPreview = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            _detected = null;
            if (!options.Uninstall && !options.IgnoreInstalled) _detected = DetectInstalled();
            if (options.Uninstall)
            {
                _mode = ParseMode(options.Mode);
                _installPath = string.IsNullOrEmpty(options.InstallDir) ? "" : options.InstallDir;
                if (_installPath.Length == 0)
                {
                    PreviousInstall detected = DetectInstalled();
                    if (detected != null)
                    {
                        _installPath = detected.Path;
                        if (string.IsNullOrEmpty(options.Mode)) _mode = detected.AllUsers ? InstallMode.AllUsers : InstallMode.CurrentUser;
                    }
                }
                _pathAuto = true;
            }
            else if (_detected != null && !string.IsNullOrEmpty(_detected.Path))
            {
                _mode = _detected.AllUsers ? InstallMode.AllUsers : InstallMode.CurrentUser;
                _installPath = _detected.Path;
                _pathAuto = true;
            }
            else
            {
                _mode = InstallMode.CurrentUser;
                _installPath = DefaultPath(_mode);
                _pathAuto = true;
            }
            _licenseAgreed = false;
            _launchApp = true;
            _installing = false;
            _errorText = "";
            _errorOperation = "install";
            _statusText = "";
            _progress = 0f;
            _progressIndeterminate = false;
            _progressTotal = 0;

            _licensePane = new LicensePane(LoadTextResource("MoPrint.InstallerUI.license.txt"), _scale);
            _licensePane.Visible = false;
            _pathBox = new TextBox();
            _pathBox.BorderStyle = BorderStyle.None;
            _pathBox.AutoSize = false;
            _pathBox.Font = FontPx(14f, FontStyle.Regular, false);
            _pathBox.ForeColor = Theme.TextPrimary;
            _pathBox.BackColor = Color.FromArgb(252, 253, 254);
            _pathBox.MaxLength = 240;
            _pathBox.Visible = false;
            _pathBox.TextChanged += PathBoxTextChanged;
            _pathBox.GotFocus += delegate { Invalidate(); };
            _pathBox.LostFocus += delegate { Invalidate(); };
            _pathBox.KeyDown += PathBoxKeyDown;
            Controls.Add(_licensePane);
            Controls.Add(_pathBox);

            _animTimer = new System.Windows.Forms.Timer();
            _animTimer.Interval = 33;
            _animTimer.Tick += delegate
            {
                if (_page == InstallerPage.Progress || _page == InstallerPage.UninstallProgress)
                {
                    _animPhase += 0.048f;
                    if (_animPhase >= 1f) _animPhase -= 1f;
                    Invalidate();
                }
            };

            _page = options.Uninstall ? InstallerPage.UninstallConfirm : InstallerPage.Welcome;
            ApplyPageChildren();
            UpdateAnimTimer();
            LayoutChildren();
        }

        private float GetSystemScale()
        {
            try
            {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
                {
                    float dpi = g.DpiX;
                    if (dpi > 0f) return dpi / 96f;
                }
            }
            catch { }
            return 1f;
        }

        private static Image LoadEmbeddedImage(string name)
        {
            Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
            if (stream == null) return null;
            using (stream)
            {
                using (Image temp = Image.FromStream(stream))
                {
                    return new Bitmap(temp);
                }
            }
        }

        private static string LoadTextResource(string name)
        {
            Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
            if (stream == null) return "";
            using (stream)
            using (StreamReader reader = new StreamReader(stream, Encoding.UTF8))
            {
                return reader.ReadToEnd();
            }
        }

        private Font FontPx(float px, FontStyle style, bool display)
        {
            string key = (display ? "d|" : "t|") + px.ToString("0.###") + "|" + ((int)style).ToString();
            Font font;
            if (_fonts.TryGetValue(key, out font)) return font;
            font = new Font(display ? Fonts.Display : Fonts.Text, px * _scale, style, GraphicsUnit.Pixel);
            _fonts[key] = font;
            return font;
        }

        private RectangleF R(float x, float y, float width, float height)
        {
            return new RectangleF(x * _scale, y * _scale, width * _scale, height * _scale);
        }

        private static InstallMode ParseMode(string value)
        {
            string mode = (value ?? "").Trim().ToLowerInvariant();
            if (mode == "all" || mode == "allusers" || mode == "all users") return InstallMode.AllUsers;
            return InstallMode.CurrentUser;
        }

        private static string DefaultPath(InstallMode mode)
        {
            if (mode == InstallMode.AllUsers)
            {
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "moprint");
            }
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "moprint");
        }

        private PreviousInstall DetectInstalled()
        {
            List<PreviousInstall> found = new List<PreviousInstall>();
            RegistryHive[] hives = new RegistryHive[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser };
            for (int hi = 0; hi < hives.Length; hi++)
            {
                CollectUninstallEntries(hives[hi], RegistryView.Registry64, found);
                CollectUninstallEntries(hives[hi], RegistryView.Registry32, found);
            }
            if (found.Count == 0) return null;
            PreviousInstall best = null;
            for (int i = 0; i < found.Count; i++)
            {
                PreviousInstall item = found[i];
                if (best == null) { best = item; continue; }
                int cmp = CompareVersions(item.Version, best.Version);
                if (cmp > 0 || (cmp == 0 && item.AllUsers && !best.AllUsers)) best = item;
            }
            return best;
        }

        private static void CollectUninstallEntries(RegistryHive hive, RegistryView view, List<PreviousInstall> found)
        {
            try
            {
                using (RegistryKey baseKey = RegistryKey.OpenBaseKey(hive, view))
                using (RegistryKey uninstall = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"))
                {
                    if (uninstall == null) return;
                    string[] names = uninstall.GetSubKeyNames();
                    for (int i = 0; i < names.Length; i++)
                    {
                        try
                        {
                            using (RegistryKey key = uninstall.OpenSubKey(names[i]))
                            {
                                if (key == null) continue;
                                string displayName = key.GetValue("DisplayName") as string;
                                if (string.IsNullOrEmpty(displayName)) continue;
                                if (!(displayName.StartsWith("墨印") || displayName.StartsWith("MoPrint", StringComparison.OrdinalIgnoreCase))) continue;
                                string location = key.GetValue("InstallLocation") as string;
                                string uninstallString = key.GetValue("UninstallString") as string;
                                if (string.IsNullOrEmpty(location) && !string.IsNullOrEmpty(uninstallString))
                                {
                                    location = PathFromUninstallString(uninstallString);
                                }
                                if (string.IsNullOrEmpty(location)) continue;
                                string path = location.Trim().Trim('"');
                                if (path.Length == 0) continue;
                                PreviousInstall item = new PreviousInstall();
                                item.DisplayName = displayName;
                                item.Version = (key.GetValue("DisplayVersion") as string) ?? VersionFromDisplayName(displayName);
                                item.Path = path;
                                item.AllUsers = !string.IsNullOrEmpty(uninstallString) && uninstallString.IndexOf("/allusers", StringComparison.OrdinalIgnoreCase) >= 0;
                                bool duplicate = false;
                                for (int j = 0; j < found.Count; j++)
                                {
                                    if (string.Equals(found[j].Path, item.Path, StringComparison.OrdinalIgnoreCase) && found[j].AllUsers == item.AllUsers)
                                    {
                                        duplicate = true;
                                        break;
                                    }
                                }
                                if (!duplicate) found.Add(item);
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        private static string PathFromUninstallString(string uninstallString)
        {
            if (string.IsNullOrEmpty(uninstallString)) return "";
            string value = uninstallString.Trim();
            if (value.StartsWith("\""))
            {
                int end = value.IndexOf('"', 1);
                if (end > 1) value = value.Substring(1, end - 1);
            }
            else
            {
                int cut = value.IndexOf(" /", StringComparison.Ordinal);
                if (cut > 0) value = value.Substring(0, cut);
                else value = value.Split(' ')[0];
            }
            try { return Path.GetDirectoryName(value.Trim()) ?? ""; }
            catch { return ""; }
        }

        private static string VersionFromDisplayName(string displayName)
        {
            if (string.IsNullOrEmpty(displayName)) return "";
            for (int i = 0; i < displayName.Length; i++)
            {
                if (char.IsDigit(displayName[i]))
                {
                    StringBuilder sb = new StringBuilder();
                    for (int j = i; j < displayName.Length; j++)
                    {
                        char c = displayName[j];
                        if (char.IsDigit(c) || c == '.') sb.Append(c);
                        else break;
                    }
                    return sb.ToString();
                }
            }
            return "";
        }

        private static int CompareVersions(string a, string b)
        {
            string[] left = (a ?? "0").Replace("v", "").Replace("V", "").Split('.');
            string[] right = (b ?? "0").Replace("v", "").Replace("V", "").Split('.');
            int count = Math.Max(left.Length, right.Length);
            for (int i = 0; i < count; i++)
            {
                int x = 0;
                int y = 0;
                if (i < left.Length) int.TryParse(left[i], out x);
                if (i < right.Length) int.TryParse(right[i], out y);
                if (x > y) return 1;
                if (x < y) return -1;
            }
            return 0;
        }

        private void PathBoxTextChanged(object sender, EventArgs e)
        {
            if (_syncingPath) return;
            _installPath = _pathBox.Text;
            _pathAuto = false;
            _pathError = false;
            Invalidate();
        }

        private void PathBoxKeyDown(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Enter)
            {
                e.SuppressKeyPress = true;
                e.Handled = true;
                HandleEnter();
            }
            else if (e.KeyCode == Keys.Escape)
            {
                e.SuppressKeyPress = true;
                e.Handled = true;
                HandleEscape();
            }
        }

        private void SyncPathBox()
        {
            if (_pathBox == null) return;
            _syncingPath = true;
            _pathBox.Text = _installPath ?? "";
            _syncingPath = false;
        }

        private void ApplyPageChildren()
        {
            bool showLicense = _page == InstallerPage.License;
            bool showPath = _page == InstallerPage.Options;
            if (_licensePane != null) _licensePane.Visible = showLicense;
            if (_pathBox != null) _pathBox.Visible = showPath;
            if (showPath) SyncPathBox();
        }

        private void UpdateAnimTimer()
        {
            if (_animTimer == null) return;
            bool shouldRun = _page == InstallerPage.Progress || _page == InstallerPage.UninstallProgress;
            if (shouldRun && !_animTimer.Enabled) _animTimer.Start();
            else if (!shouldRun && _animTimer.Enabled) _animTimer.Stop();
        }

        private void SetPage(InstallerPage page)
        {
            _page = page;
            ApplyPageChildren();
            UpdateAnimTimer();
            if (page == InstallerPage.License && IsHandleCreated)
            {
                _licensePane.Focus();
            }
            Invalidate();
        }

        private void LayoutChildren()
        {
            if (_licensePane != null)
            {
                _licensePane.Bounds = Rectangle.Round(R(PageMargin, 160f, PageWidth, 256f));
            }
            if (_pathBox != null)
            {
                RectangleF field = R(PageMargin, 376f, 560f, 40f);
                int boxHeight = (int)Math.Round(24f * _scale);
                int x = (int)Math.Round(field.X + 14f * _scale);
                int y = (int)Math.Round(field.Y + (field.Height - boxHeight) / 2f);
                int w = (int)Math.Round(field.Width - 28f * _scale);
                _pathBox.SetBounds(x, y, w, boxHeight);
            }
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (Width <= 0 || Height <= 0) return;
            using (GraphicsPath path = Ui.RoundRect(new RectangleF(0, 0, Width, Height), 28f * _scale))
            {
                Region old = Region;
                Region = new Region(path);
                if (old != null) old.Dispose();
            }
            LayoutChildren();
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            _hits.Clear();
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.CompositingQuality = CompositingQuality.HighQuality;

            DrawWindowBackground(g);
            DrawWindowChrome(g);

            if (_page == InstallerPage.Welcome) DrawWelcome(g);
            else if (_page == InstallerPage.License) DrawLicense(g);
            else if (_page == InstallerPage.Options) DrawOptions(g);
            else if (_page == InstallerPage.Progress || _page == InstallerPage.UninstallProgress) DrawProgress(g);
            else if (_page == InstallerPage.Finish) DrawFinish(g);
            else if (_page == InstallerPage.UninstallConfirm) DrawUninstallConfirm(g);
            else if (_page == InstallerPage.UninstallFinish) DrawUninstallFinish(g);
            else if (_page == InstallerPage.Error) DrawError(g);
        }

        private void DrawWindowBackground(Graphics g)
        {
            RectangleF full = new RectangleF(0, 0, Width, Height);
            using (LinearGradientBrush background = new LinearGradientBrush(full, Theme.WindowTop, Theme.WindowBottom, 128f))
            {
                g.FillRectangle(background, full);
            }
            DrawGlow(g, Width * 0.16f, Height * 0.03f, Width * 0.45f, Height * 0.38f, Color.FromArgb(125, 255, 255, 255));
            DrawGlow(g, Width * 0.95f, Height * 0.92f, Width * 0.44f, Height * 0.42f, Color.FromArgb(75, 197, 214, 231));
            DrawGlow(g, Width * 0.78f, Height * 0.12f, Width * 0.34f, Height * 0.28f, Color.FromArgb(60, 255, 255, 255));

            using (GraphicsPath path = Ui.RoundRect(new RectangleF(0.5f, 0.5f, Width - 1f, Height - 1f), 28f * _scale))
            {
                using (Pen border = new Pen(Color.FromArgb(150, 255, 255, 255), Math.Max(1f, _scale)))
                {
                    g.DrawPath(border, path);
                }
            }
        }

        private static void DrawGlow(Graphics g, float cx, float cy, float rx, float ry, Color center)
        {
            using (GraphicsPath path = new GraphicsPath())
            {
                path.AddEllipse(cx - rx, cy - ry, rx * 2f, ry * 2f);
                using (PathGradientBrush brush = new PathGradientBrush(path))
                {
                    brush.CenterPoint = new PointF(cx, cy);
                    brush.CenterColor = center;
                    brush.SurroundColors = new Color[] { Color.FromArgb(0, center.R, center.G, center.B) };
                    g.FillPath(brush, path);
                }
            }
        }

        private void DrawWindowChrome(Graphics g)
        {
            float y = 24f * _scale;
            DrawTrafficLight(g, 28f * _scale, y, Color.FromArgb(236, 106, 94), "chrome.close", !_installing, "x");
            DrawTrafficLight(g, 48f * _scale, y, Color.FromArgb(244, 191, 79), "chrome.min", true, "-");
            DrawTrafficLight(g, 68f * _scale, y, Color.FromArgb(170, 192, 174), null, false, null);
            bool uninstallChrome = _options.Uninstall || _page == InstallerPage.UninstallConfirm || _page == InstallerPage.UninstallProgress || _page == InstallerPage.UninstallFinish;
            DrawText(g, uninstallChrome ? "墨印卸载器" : "墨印安装器", 11.5f, FontStyle.Bold, Theme.TextSecondary, R(0, 12f, 760f, 24f), StringAlignment.Center, StringAlignment.Center, false, false);
        }

        private void DrawTrafficLight(Graphics g, float cx, float cy, Color color, string id, bool enabled, string glyph)
        {
            float radius = 6f * _scale;
            if (id != null)
            {
                AddHit(id, new RectangleF(cx - 12f * _scale, cy - 12f * _scale, 24f * _scale, 24f * _scale), enabled, delegate
                {
                    if (id == "chrome.close") CloseWindow();
                    else if (id == "chrome.min") WindowState = FormWindowState.Minimized;
                });
            }
            bool hover = id != null && enabled && _hoverId == id;
            using (SolidBrush brush = new SolidBrush(hover ? Ui.Blend(color, Color.White, 0.10) : color))
            {
                g.FillEllipse(brush, cx - radius, cy - radius, radius * 2f, radius * 2f);
            }
            using (Pen border = new Pen(Color.FromArgb(28, 0, 0, 0), Math.Max(1f, _scale * 0.8f)))
            {
                g.DrawEllipse(border, cx - radius, cy - radius, radius * 2f, radius * 2f);
            }
            if (!enabled && id == null) return;
            if (!string.IsNullOrEmpty(glyph) && hover)
            {
                using (Pen pen = new Pen(Color.FromArgb(130, 40, 35, 35), Math.Max(1.2f, _scale * 1.3f)))
                {
                    pen.StartCap = LineCap.Round;
                    pen.EndCap = LineCap.Round;
                    if (glyph == "x")
                    {
                        g.DrawLine(pen, cx - 2.6f * _scale, cy - 2.6f * _scale, cx + 2.6f * _scale, cy + 2.6f * _scale);
                        g.DrawLine(pen, cx + 2.6f * _scale, cy - 2.6f * _scale, cx - 2.6f * _scale, cy + 2.6f * _scale);
                    }
                    else if (glyph == "-")
                    {
                        g.DrawLine(pen, cx - 2.8f * _scale, cy, cx + 2.8f * _scale, cy);
                    }
                }
            }
        }

        private void DrawText(Graphics g, string text, float px, FontStyle style, Color color, RectangleF rect, StringAlignment align, StringAlignment lineAlign, bool wrap, bool display)
        {
            if (string.IsNullOrEmpty(text)) return;
            using (StringFormat format = (StringFormat)StringFormat.GenericTypographic.Clone())
            {
                format.Alignment = align;
                format.LineAlignment = lineAlign;
                format.HotkeyPrefix = HotkeyPrefix.None;
                if (wrap)
                {
                    format.Trimming = StringTrimming.None;
                    format.FormatFlags = StringFormatFlags.NoClip;
                }
                else
                {
                    format.Trimming = StringTrimming.EllipsisCharacter;
                    format.FormatFlags = StringFormatFlags.NoWrap | StringFormatFlags.NoClip;
                }
                using (SolidBrush brush = new SolidBrush(color))
                {
                    g.DrawString(text, FontPx(px, style, display), brush, rect, format);
                }
            }
        }

        private float MeasureWidth(Graphics g, string text, float px, FontStyle style, bool display)
        {
            using (StringFormat format = (StringFormat)StringFormat.GenericTypographic.Clone())
            using (SolidBrush brush = new SolidBrush(Theme.TextPrimary))
            {
                return g.MeasureString(text, FontPx(px, style, display), 10000, format).Width;
            }
        }

        private void DrawFrostedPanel(Graphics g, RectangleF rect, float radius, int alphaTop, int alphaBottom)
        {
            using (GraphicsPath path = Ui.RoundRect(rect, radius))
            {
                using (LinearGradientBrush brush = new LinearGradientBrush(rect, Color.FromArgb(alphaTop, 255, 255, 255), Color.FromArgb(alphaBottom, 255, 255, 255), 90f))
                {
                    g.FillPath(brush, path);
                }
                using (Pen pen = new Pen(Color.FromArgb(90, 255, 255, 255), Math.Max(1f, _scale)))
                {
                    g.DrawPath(pen, path);
                }
            }
        }

        private void AddHit(string id, RectangleF bounds, bool enabled, Action click)
        {
            HitTarget hit = new HitTarget();
            hit.Id = id;
            hit.Bounds = bounds;
            hit.Enabled = enabled;
            hit.Click = click;
            _hits.Add(hit);
        }

        private HitTarget HitAt(Point point)
        {
            for (int i = _hits.Count - 1; i >= 0; i--)
            {
                if (_hits[i].Bounds.Contains(point)) return _hits[i];
            }
            return null;
        }

        private void DrawPageHeader(Graphics g, string title, string subtitle)
        {
            DrawText(g, title, 30f, FontStyle.Bold, Theme.TextPrimary, R(PageMargin, 72f, PageWidth, 44f), StringAlignment.Near, StringAlignment.Center, false, true);
            if (!string.IsNullOrEmpty(subtitle))
            {
                DrawText(g, subtitle, 13.5f, FontStyle.Regular, Theme.TextSecondary, R(PageMargin, 120f, PageWidth, 24f), StringAlignment.Near, StringAlignment.Center, false, false);
            }
        }

        private void DrawButton(Graphics g, string id, RectangleF rect, string text, ButtonKind kind, bool enabled, Action click, float fontSize)
        {
            AddHit(id, rect, enabled, click);
            bool hover = enabled && _hoverId == id;
            bool pressed = enabled && _pressedId == id;
            Color fill;
            Color textColor = Color.White;
            Color border = Color.Transparent;
            if (kind == ButtonKind.Primary)
            {
                fill = !enabled ? Color.FromArgb(190, 202, 213) : pressed ? Theme.AccentPressed : hover ? Theme.AccentHover : Theme.Accent;
            }
            else if (kind == ButtonKind.Destructive)
            {
                fill = pressed ? Ui.Blend(Theme.Danger, Color.Black, 0.16) : hover ? Ui.Blend(Theme.Danger, Color.White, 0.08) : Theme.Danger;
            }
            else
            {
                fill = paddingColor(pressed ? 95 : hover ? 190 : 140);
                textColor = Theme.TextPrimary;
                border = Color.FromArgb(50, 44, 54, 68);
            }
            using (GraphicsPath path = Ui.RoundRect(rect, 12f * _scale))
            {
                using (SolidBrush brush = new SolidBrush(fill)) g.FillPath(brush, path);
                if (border.A > 0)
                {
                    using (Pen pen = new Pen(border, Math.Max(1f, _scale))) g.DrawPath(pen, path);
                }
            }
            DrawText(g, text, fontSize, FontStyle.Bold, enabled ? textColor : Color.FromArgb(245, 250, 255), rect, StringAlignment.Center, StringAlignment.Center, false, false);
        }

        private static Color paddingColor(int alpha)
        {
            return Color.FromArgb(alpha, 255, 255, 255);
        }

        private void DrawFooterButtons(Graphics g, string primaryText, ButtonKind primaryKind, bool primaryEnabled, Action primaryClick, string secondaryText, Action secondaryClick, bool secondaryEnabled)
        {
            float primaryWidth = 128f;
            float primaryX = WindowWidth - PageMargin - primaryWidth;
            DrawButton(g, "footer.primary", R(primaryX, 504f, primaryWidth, 40f), primaryText, primaryKind, primaryEnabled, primaryClick, 14f);
            if (!string.IsNullOrEmpty(secondaryText))
            {
                float measured = 0f;
                using (Graphics temp = CreateGraphics())
                {
                    measured = MeasureWidth(temp, secondaryText, 14f, FontStyle.Bold, false);
                }
                float secondaryWidth = Math.Max(88f, (float)Math.Ceiling((measured / _scale + 32f) / 8f) * 8f);
                float secondaryX = primaryX - 16f - secondaryWidth;
                DrawButton(g, "footer.secondary", R(secondaryX, 504f, secondaryWidth, 40f), secondaryText, ButtonKind.Secondary, secondaryEnabled, secondaryClick, 14f);
            }
        }

        private void DrawCheckbox(Graphics g, string id, float x, float y, string label, bool isChecked, Action toggle)
        {
            float box = 16f;
            RectangleF boxRect = R(x, y, box, box);
            float labelWidth = 0f;
            using (Graphics temp = CreateGraphics())
            {
                labelWidth = MeasureWidth(temp, label, 13f, FontStyle.Regular, false) / _scale;
            }
            RectangleF hitRect = R(x - 6f, y - 6f, box + 12f + 8f + labelWidth + 8f, box + 12f);
            AddHit(id, hitRect, true, toggle);
            bool hover = _hoverId == id;
            using (GraphicsPath path = Ui.RoundRect(boxRect, 5f * _scale))
            {
                if (isChecked)
                {
                    using (SolidBrush brush = new SolidBrush(Theme.Accent)) g.FillPath(brush, path);
                }
                else
                {
                    using (SolidBrush brush = new SolidBrush(Color.FromArgb(175, 255, 255, 255))) g.FillPath(brush, path);
                    using (Pen pen = new Pen(hover ? Theme.Accent : Color.FromArgb(95, 48, 57, 72), Math.Max(1f, _scale))) g.DrawPath(pen, path);
                }
            }
            if (isChecked)
            {
                using (Pen pen = new Pen(Color.White, Math.Max(1.6f, _scale * 1.8f)))
                {
                    pen.StartCap = LineCap.Round;
                    pen.EndCap = LineCap.Round;
                    pen.LineJoin = LineJoin.Round;
                    PointF[] points = new PointF[]
                    {
                        new PointF((x + 3.6f) * _scale, (y + 8.2f) * _scale),
                        new PointF((x + 6.8f) * _scale, (y + 11.4f) * _scale),
                        new PointF((x + 12.4f) * _scale, (y + 5f) * _scale)
                    };
                    g.DrawLines(pen, points);
                }
            }
            DrawText(g, label, 13f, FontStyle.Regular, Theme.TextPrimary, R(x + 24f, y - 3f, labelWidth + 20f, 22f), StringAlignment.Near, StringAlignment.Center, false, false);
        }

        private void DrawModeCard(Graphics g, InstallMode mode, string title, string description)
        {
            float y = mode == InstallMode.CurrentUser ? 184f : 264f;
            RectangleF rect = R(PageMargin, y, PageWidth, 72f);
            string id = mode == InstallMode.CurrentUser ? "mode.current" : "mode.all";
            AddHit(id, rect, true, delegate { SelectMode(mode); });
            bool selected = _mode == mode;
            bool hover = _hoverId == id;
            using (GraphicsPath path = Ui.RoundRect(rect, 16f * _scale))
            {
                Color top = selected ? Color.FromArgb(215, 255, 255, 255) : hover ? Color.FromArgb(190, 255, 255, 255) : Color.FromArgb(150, 255, 255, 255);
                Color bottom = selected ? Theme.AccentSoft : Color.FromArgb(130, 255, 255, 255);
                using (LinearGradientBrush brush = new LinearGradientBrush(rect, top, bottom, 90f))
                {
                    g.FillPath(brush, path);
                }
                using (Pen pen = new Pen(selected ? Color.FromArgb(150, Theme.Accent) : hover ? Color.FromArgb(90, Theme.Accent) : Color.FromArgb(42, 40, 52, 68), (selected ? 1.5f : 1f) * _scale))
                {
                    g.DrawPath(pen, path);
                }
            }
            float cx = 48f + 22f;
            float cy = y + 32f;
            float r = 9f;
            using (SolidBrush brush = new SolidBrush(selected ? Theme.Accent : Color.FromArgb(160, 255, 255, 255)))
            {
                g.FillEllipse(brush, (cx - r) * _scale, (cy - r) * _scale, r * 2f * _scale, r * 2f * _scale);
            }
            using (Pen pen = new Pen(selected ? Color.Transparent : Color.FromArgb(100, 60, 70, 86), Math.Max(1f, _scale)))
            {
                if (!selected) g.DrawEllipse(pen, (cx - r) * _scale, (cy - r) * _scale, r * 2f * _scale, r * 2f * _scale);
            }
            if (selected)
            {
                using (SolidBrush brush = new SolidBrush(Color.White))
                {
                    g.FillEllipse(brush, (cx - 3f) * _scale, (cy - 3f) * _scale, 6f * _scale, 6f * _scale);
                }
            }
            DrawText(g, title, 14f, FontStyle.Bold, Theme.TextPrimary, R(PageMargin + 48f, y + 12f, PageWidth - 72f, 22f), StringAlignment.Near, StringAlignment.Center, false, false);
            DrawText(g, description, 12f, FontStyle.Regular, Theme.TextSecondary, R(PageMargin + 48f, y + 36f, PageWidth - 72f, 22f), StringAlignment.Near, StringAlignment.Center, false, false);
        }

        private void DrawWelcome(Graphics g)
        {
            if (_icon != null)
            {
                RectangleF iconRect = R(324f, 136f, 112f, 112f);
                g.DrawImage(_icon, iconRect);
            }
            DrawText(g, "欢迎使用墨印", 32f, FontStyle.Bold, Theme.TextPrimary, R(PageMargin, 272f, PageWidth, 44f), StringAlignment.Center, StringAlignment.Center, false, true);
            DrawText(g, "版本 " + _options.Version + " · 本地打印工作台", 13.5f, FontStyle.Regular, Theme.TextSecondary, R(PageMargin, 320f, PageWidth, 24f), StringAlignment.Center, StringAlignment.Center, false, false);
            DrawText(g, "文件、订单和收款数据只保存在这台电脑上；\n手机扫码后在同一局域网内提交，无需联网上传。", 13f, FontStyle.Regular, Theme.TextSecondary, R(100f, 352f, 560f, 44f), StringAlignment.Center, StringAlignment.Near, true, false);
            DrawFeaturePills(g, new string[] { "本地处理", "手机下单", "计价与标签" }, 416f);
            DrawFooterButtons(g, "继续", ButtonKind.Primary, true, delegate { SetPage(InstallerPage.License); }, "", null, true);
        }

        private void DrawFeaturePills(Graphics g, string[] labels, float y)
        {
            float[] widths = new float[labels.Length];
            float total = 0f;
            using (Graphics temp = CreateGraphics())
            {
                for (int i = 0; i < labels.Length; i++)
                {
                    widths[i] = (float)Math.Ceiling((MeasureWidth(temp, labels[i], 12f, FontStyle.Regular, false) / _scale + 28f) / 8f) * 8f;
                    total += widths[i];
                }
            }
            total += (labels.Length - 1) * 8f;
            float x = (WindowWidth - total) / 2f;
            for (int i = 0; i < labels.Length; i++)
            {
                RectangleF rect = R(x, y, widths[i], 28f);
                using (GraphicsPath path = Ui.RoundRect(rect, 14f * _scale))
                {
                    using (SolidBrush brush = new SolidBrush(Color.FromArgb(95, 255, 255, 255))) g.FillPath(brush, path);
                    using (Pen pen = new Pen(Color.FromArgb(115, 255, 255, 255), Math.Max(1f, _scale))) g.DrawPath(pen, path);
                }
                DrawText(g, labels[i], 12f, FontStyle.Regular, Theme.TextSecondary, rect, StringAlignment.Center, StringAlignment.Center, false, false);
                x += widths[i] + 8f;
            }
        }

        private void DrawLicense(Graphics g)
        {
            DrawPageHeader(g, "墨印安装与使用协议", "请阅读以下条款，勾选同意后继续安装。");
            DrawCheckbox(g, "license.agree", PageMargin, 432f, "我已阅读并同意《墨印安装与使用协议》", _licenseAgreed, delegate
            {
                _licenseAgreed = !_licenseAgreed;
                Invalidate();
            });
            DrawFooterButtons(g, "同意并继续", ButtonKind.Primary, _licenseAgreed, delegate { SetPage(InstallerPage.Options); }, "返回", delegate { SetPage(InstallerPage.Welcome); }, true);
        }

        private void DrawOptions(Graphics g)
        {
            string subtitle = "选择安装方式与安装位置。";
            if (_detected != null)
            {
                string current = string.IsNullOrEmpty(_detected.Version) ? _detected.DisplayName : _detected.Version;
                subtitle = "检测到已安装 " + current + "，将更新为 " + _options.Version + "，数据会保留。";
            }
            DrawPageHeader(g, "安装选项", subtitle);
            DrawText(g, "安装方式", 12f, FontStyle.Bold, Theme.TextSecondary, R(PageMargin, 160f, PageWidth, 18f), StringAlignment.Near, StringAlignment.Center, false, false);
            DrawModeCard(g, InstallMode.CurrentUser, "仅为我安装", "不需要管理员权限，适合这台电脑的个人使用");
            DrawModeCard(g, InstallMode.AllUsers, "为所有用户安装", "需要管理员授权，程序会写入 Program Files");
            DrawText(g, "安装位置", 12f, FontStyle.Bold, Theme.TextSecondary, R(PageMargin, 352f, PageWidth, 18f), StringAlignment.Near, StringAlignment.Center, false, false);

            RectangleF field = R(PageMargin, 376f, 560f, 40f);
            bool focused = _pathBox.Focused || _pathBox.ContainsFocus;
            bool hover = _hoverId == "path.field";
            using (GraphicsPath path = Ui.RoundRect(field, 12f * _scale))
            {
                using (SolidBrush brush = new SolidBrush(Color.FromArgb(252, 253, 254))) g.FillPath(brush, path);
                Color border = _pathError ? Theme.Danger : focused ? Theme.Accent : hover ? Color.FromArgb(125, Theme.Accent) : Theme.ControlBorder;
                using (Pen pen = new Pen(border, (focused || _pathError) ? 1.6f * _scale : Math.Max(1f, _scale))) g.DrawPath(pen, path);
            }
            AddHit("path.field", field, true, delegate
            {
                _pathBox.Focus();
                _pathBox.SelectAll();
            });

            DrawButton(g, "path.choose", R(616f, 376f, 96f, 40f), "选择…", ButtonKind.Secondary, true, BrowseFolder, 13f);
            if (_pathError)
            {
                DrawText(g, _errorText, 12f, FontStyle.Regular, Theme.Danger, R(PageMargin, 424f, PageWidth, 22f), StringAlignment.Near, StringAlignment.Center, false, false);
            }
            else
            {
                string size = Ui.FormatSize(BuildInfo.InstalledBytes);
                DrawText(g, "需要约 " + size + " 磁盘空间 · 安装不会删除订单与设置", 12f, FontStyle.Regular, Theme.TextTertiary, R(PageMargin, 424f, PageWidth, 22f), StringAlignment.Near, StringAlignment.Center, false, false);
            }
            DrawText(g, "桌面与开始菜单快捷方式会自动创建。", 12f, FontStyle.Regular, Theme.TextTertiary, R(PageMargin, 456f, PageWidth, 22f), StringAlignment.Near, StringAlignment.Center, false, false);
            DrawFooterButtons(g, "安装", ButtonKind.Primary, true, delegate { StartInstall(); }, "返回", delegate { SetPage(InstallerPage.License); }, true);
        }

        private void DrawProgress(Graphics g)
        {
            bool uninstall = _page == InstallerPage.UninstallProgress;
            DrawPageHeader(g, uninstall ? "正在卸载墨印" : "正在安装墨印", "请保持窗口开启，完成后会自动继续。");
            if (_icon != null)
            {
                g.DrawImage(_icon, R(344f, 168f, 72f, 72f));
            }
            RectangleF track = R(140f, 304f, 480f, 16f);
            using (GraphicsPath trackPath = Ui.RoundRect(track, 12f * _scale))
            {
                using (SolidBrush brush = new SolidBrush(Color.FromArgb(55, 58, 73, 92))) g.FillPath(brush, trackPath);
            }
            if (_progressIndeterminate)
            {
                float segmentWidth = 150f * _scale;
                float travel = track.Width - segmentWidth;
                float t = (float)((Math.Sin((_animPhase - 0.25f) * Math.PI * 2.0) + 1.0) / 2.0);
                RectangleF segment = new RectangleF(track.X + travel * t, track.Y, segmentWidth, track.Height);
                using (SolidBrush brush = new SolidBrush(Color.FromArgb(225, Theme.Accent)))
                {
                    Ui.FillRound(g, segment, 12f * _scale, brush);
                }
            }
            else
            {
                float width = Math.Max(0f, track.Width * (float)Math.Max(0.0, Math.Min(1.0, _progress)));
                if (width > 0f)
                {
                    RectangleF fill = new RectangleF(track.X, track.Y, Math.Max(width, 8f * _scale), track.Height);
                    using (LinearGradientBrush brush = new LinearGradientBrush(fill, Color.FromArgb(115, 160, 197), Color.FromArgb(61, 116, 163), 0f))
                    {
                        Ui.FillRound(g, fill, 12f * _scale, brush);
                    }
                }
            }
            string status = _statusText;
            if (!string.IsNullOrEmpty(status) && !_progressIndeterminate)
            {
                status = Math.Round(_progress * 100.0).ToString("0") + "% · " + status;
            }
            else if (string.IsNullOrEmpty(status))
            {
                status = uninstall ? "正在移除程序文件..." : "正在写入程序文件...";
            }
            DrawText(g, status, 13f, FontStyle.Regular, Theme.TextSecondary, R(PageMargin, 336f, PageWidth, 24f), StringAlignment.Center, StringAlignment.Center, false, false);
            if (!string.IsNullOrEmpty(_installPath))
            {
                DrawText(g, "安装位置：" + _installPath, 11.5f, FontStyle.Regular, Theme.TextTertiary, R(PageMargin, 368f, PageWidth, 20f), StringAlignment.Center, StringAlignment.Center, false, false);
            }
        }

        private void DrawFinish(Graphics g)
        {
            if (_icon != null)
            {
                g.DrawImage(_icon, R(328f, 144f, 104f, 104f));
            }
            DrawSuccessBadge(g, 400f, 216f, 34f);
            DrawText(g, "墨印已安装", 32f, FontStyle.Bold, Theme.TextPrimary, R(PageMargin, 272f, PageWidth, 44f), StringAlignment.Center, StringAlignment.Center, false, true);
            DrawText(g, "安装完成，可以开始使用了。", 14f, FontStyle.Regular, Theme.TextSecondary, R(PageMargin, 320f, PageWidth, 24f), StringAlignment.Center, StringAlignment.Center, false, false);
            DrawText(g, "版本 " + _options.Version, 12f, FontStyle.Regular, Theme.TextTertiary, R(PageMargin, 352f, PageWidth, 20f), StringAlignment.Center, StringAlignment.Center, false, false);
            float labelWidth = 0f;
            using (Graphics temp = CreateGraphics())
            {
                labelWidth = MeasureWidth(temp, "启动墨印", 13f, FontStyle.Regular, false) / _scale;
            }
            float rowWidth = 16f + 8f + labelWidth;
            float x = (WindowWidth - rowWidth) / 2f;
            DrawCheckbox(g, "finish.launch", x, 400f, "启动墨印", _launchApp, delegate
            {
                _launchApp = !_launchApp;
                Invalidate();
            });
            DrawFooterButtons(g, "完成", ButtonKind.Primary, true, FinishAndClose, "访问项目主页", OpenHomepage, true);
        }

        private void DrawSuccessBadge(Graphics g, float x, float y, float size)
        {
            RectangleF circle = R(x, y, size, size);
            using (SolidBrush brush = new SolidBrush(Theme.Success)) g.FillEllipse(brush, circle);
            using (Pen pen = new Pen(Color.White, Math.Max(1.8f, _scale * 2.0f)))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                pen.LineJoin = LineJoin.Round;
                PointF[] pts = new PointF[]
                {
                    new PointF((x + 9f) * _scale, (y + 17.5f) * _scale),
                    new PointF((x + 14.5f) * _scale, (y + 23f) * _scale),
                    new PointF((x + 25f) * _scale, (y + 11.5f) * _scale)
                };
                g.DrawLines(pen, pts);
            }
        }

        private void DrawUninstallConfirm(Graphics g)
        {
            DrawPageHeader(g, "卸载墨印", "将移除墨印的程序文件和快捷方式。");
            if (_icon != null) g.DrawImage(_icon, R(332f, 152f, 96f, 96f));
            DrawFrostedPanel(g, R(96f, 288f, 568f, 112f), 20f * _scale, 210, 150);
            DrawText(g, "您的订单、打印设置、标签设置、接收文件与", 13f, FontStyle.Regular, Theme.TextSecondary, R(120f, 312f, 520f, 22f), StringAlignment.Center, StringAlignment.Center, false, false);
            DrawText(g, "收款记录会保留在本机，不会随程序删除。", 13f, FontStyle.Regular, Theme.TextSecondary, R(120f, 336f, 520f, 22f), StringAlignment.Center, StringAlignment.Center, false, false);
            if (!string.IsNullOrEmpty(_installPath))
            {
                DrawText(g, "安装位置：" + _installPath, 11.5f, FontStyle.Regular, Theme.TextTertiary, R(PageMargin, 416f, PageWidth, 20f), StringAlignment.Center, StringAlignment.Center, false, false);
            }
            DrawFooterButtons(g, "卸载", ButtonKind.Destructive, true, delegate { StartUninstall(); }, "取消", CloseWindow, true);
        }

        private void DrawUninstallFinish(Graphics g)
        {
            if (_icon != null) g.DrawImage(_icon, R(328f, 144f, 104f, 104f));
            DrawSuccessBadge(g, 400f, 216f, 34f);
            DrawText(g, "墨印已卸载", 32f, FontStyle.Bold, Theme.TextPrimary, R(PageMargin, 272f, PageWidth, 44f), StringAlignment.Center, StringAlignment.Center, false, true);
            DrawText(g, "程序文件和快捷方式已移除，您的订单与设置数据已保留。", 14f, FontStyle.Regular, Theme.TextSecondary, R(PageMargin, 320f, PageWidth, 44f), StringAlignment.Center, StringAlignment.Near, true, false);
            DrawFooterButtons(g, "完成", ButtonKind.Primary, true, CloseWindow, "", null, true);
        }

        private void DrawError(Graphics g)
        {
            bool uninstall = _errorOperation == "uninstall";
            DrawPageHeader(g, uninstall ? "卸载未完成" : "安装未完成", "请查看以下信息并重试。");
            DrawFrostedPanel(g, R(64f, 184f, 632f, 176f), 20f * _scale, 215, 155);
            using (SolidBrush brush = new SolidBrush(Color.FromArgb(225, Theme.Danger)))
            {
                g.FillEllipse(brush, R(96f, 208f, 26f, 26f));
            }
            DrawText(g, "!", 16f, FontStyle.Bold, Color.White, R(96f, 208f, 26f, 26f), StringAlignment.Center, StringAlignment.Center, false, false);
            string message = string.IsNullOrEmpty(_errorText) ? "操作未完成。" : _errorText;
            DrawText(g, message, 13f, FontStyle.Regular, Theme.TextPrimary, R(134f, 208f, 530f, 120f), StringAlignment.Near, StringAlignment.Near, true, false);
            if (uninstall)
            {
                DrawFooterButtons(g, "重试", ButtonKind.Primary, true, delegate { StartUninstall(); }, "关闭", CloseWindow, true);
            }
            else
            {
                DrawFooterButtons(g, "重试", ButtonKind.Primary, true, delegate { StartInstall(); }, "返回选项", delegate { SetPage(InstallerPage.Options); }, true);
            }
        }

        private void SelectMode(InstallMode mode)
        {
            if (_mode == mode) return;
            _mode = mode;
            if (_pathAuto)
            {
                _installPath = DefaultPath(mode);
                SyncPathBox();
            }
            _pathError = false;
            Invalidate();
        }

        private void BrowseFolder()
        {
            using (FolderBrowserDialog dialog = new FolderBrowserDialog())
            {
                dialog.Description = "选择墨印的安装位置";
                dialog.ShowNewFolderButton = true;
                if (!string.IsNullOrEmpty(_installPath)) dialog.SelectedPath = _installPath;
                if (dialog.ShowDialog(this) == DialogResult.OK && !string.IsNullOrEmpty(dialog.SelectedPath))
                {
                    _installPath = dialog.SelectedPath;
                    _pathAuto = false;
                    _pathError = false;
                    SyncPathBox();
                    Invalidate();
                }
            }
        }

        private bool ValidateInstallPath(out string message)
        {
            message = "";
            string raw = (_installPath ?? "").Trim().Trim('"');
            if (raw.Length == 0)
            {
                message = "请选择安装位置。";
                return false;
            }
            string full;
            try { full = Path.GetFullPath(raw); }
            catch
            {
                message = "安装路径无效，请检查后重试。";
                return false;
            }
            full = full.TrimEnd('\\', '/');
            if (full.Length <= 2)
            {
                message = "请不要直接安装到磁盘根目录。";
                return false;
            }
            if (File.Exists(full))
            {
                message = "该位置已经是一个文件，请选择文件夹。";
                return false;
            }
            string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            if (windows.Length > 0 && full.StartsWith(windows.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase))
            {
                message = "不能安装到 Windows 系统目录。";
                return false;
            }
            if (_mode == InstallMode.CurrentUser)
            {
                string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
                if (IsUnder(full, pf) || IsUnder(full, pf86))
                {
                    message = "“仅为我安装”不能使用 Program Files，请改选“为所有用户安装”或更换位置。";
                    return false;
                }
            }
            try
            {
                char[] invalid = Path.GetInvalidPathChars();
                if (full.IndexOfAny(invalid) >= 0)
                {
                    message = "安装路径中包含不允许的字符。";
                    return false;
                }
                char[] invalidName = Path.GetInvalidFileNameChars();
                string root = Path.GetPathRoot(full);
                string relative = full;
                if (!string.IsNullOrEmpty(root) && full.Length > root.Length)
                {
                    relative = full.Substring(root.Length);
                }
                string[] segments = relative.Split(new char[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries);
                for (int i = 0; i < segments.Length; i++)
                {
                    if (segments[i].IndexOfAny(invalidName) >= 0)
                    {
                        message = "安装路径中包含不允许的字符。";
                        return false;
                    }
                }
                if (!string.IsNullOrEmpty(root))
                {
                    DriveInfo drive = new DriveInfo(root);
                    long need = BuildInfo.InstalledBytes > 0 ? BuildInfo.InstalledBytes : 0;
                    if (need > 0 && drive.AvailableFreeSpace < need + 64L * 1024L * 1024L)
                    {
                        message = "磁盘剩余空间不足，请更换安装位置。";
                        return false;
                    }
                }
            }
            catch { }
            _installPath = full;
            SyncPathBox();
            return true;
        }

        private static bool IsUnder(string path, string parent)
        {
            if (string.IsNullOrEmpty(parent)) return false;
            string p = parent.TrimEnd('\\') + "\\";
            return path.StartsWith(p, StringComparison.OrdinalIgnoreCase);
        }

        private void StartInstall()
        {
            if (_installing) return;
            string message;
            if (!ValidateInstallPath(out message))
            {
                _pathError = true;
                _errorText = message;
                SetPage(InstallerPage.Options);
                return;
            }
            _pathError = false;
            _errorText = "";
            _errorOperation = "install";
            bool existed = Directory.Exists(_installPath);
            _progressTotal = BuildInfo.InstalledBytes;
            _progressIndeterminate = existed || _progressTotal <= 0;
            _progress = 0.03;
            _statusText = existed ? "正在更新已有安装..." : "正在准备安装...";
            _installing = true;
            SetPage(InstallerPage.Progress);
            Invalidate();
            bool allUsers = _mode == InstallMode.AllUsers;
            bool elevate = allUsers && !IsAdministrator();
            string arguments = "/S " + (allUsers ? "/allusers" : "/currentuser") + " /D=" + _installPath;
            StartBackgroundOperation(_options.SetupPath, arguments, elevate, false);
        }

        private void StartUninstall()
        {
            if (_installing) return;
            if (string.IsNullOrEmpty(_options.SetupPath))
            {
                _errorOperation = "uninstall";
                _errorText = "找不到卸载程序文件。";
                SetPage(InstallerPage.Error);
                return;
            }
            _errorText = "";
            _errorOperation = "uninstall";
            long initial = GetDirectoryBytes(_installPath);
            _progressTotal = initial;
            _progressIndeterminate = initial <= 0;
            _progress = 0.02;
            _statusText = "正在准备卸载...";
            _installing = true;
            SetPage(InstallerPage.UninstallProgress);
            Invalidate();
            bool allUsers = _mode == InstallMode.AllUsers;
            bool elevate = allUsers && !IsAdministrator();
            string arguments = "/S " + (allUsers ? "/allusers" : "/currentuser");
            StartBackgroundOperation(_options.SetupPath, arguments, elevate, true);
        }

        private bool IsAdministrator()
        {
            try
            {
                WindowsIdentity identity = WindowsIdentity.GetCurrent();
                WindowsPrincipal principal = new WindowsPrincipal(identity);
                return principal.IsInRole(WindowsBuiltInRole.Administrator);
            }
            catch { return false; }
        }

        private void StartBackgroundOperation(string exePath, string arguments, bool elevate, bool uninstall)
        {
            if (string.IsNullOrEmpty(exePath))
            {
                ShowErrorFromThread("找不到安装程序文件。", uninstall);
                return;
            }
            Thread thread = new Thread(delegate() { RunOperation(exePath, arguments, elevate, uninstall); });
            thread.IsBackground = true;
            thread.Start();
        }

        private void RunOperation(string exePath, string arguments, bool elevate, bool uninstall)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo();
                info.FileName = exePath;
                info.Arguments = arguments;
                info.WindowStyle = ProcessWindowStyle.Hidden;
                info.CreateNoWindow = true;
                if (elevate)
                {
                    info.UseShellExecute = true;
                    info.Verb = "runas";
                    UiThread(delegate
                    {
                        _statusText = "正在等待管理员授权...";
                        Invalidate();
                    });
                }
                else
                {
                    info.UseShellExecute = false;
                }
                Process process = new Process();
                process.StartInfo = info;
                if (!process.Start())
                {
                    ShowErrorFromThread(uninstall ? "无法启动卸载程序。" : "无法启动安装程序。", uninstall);
                    return;
                }
                while (!process.HasExited)
                {
                    long bytes = GetDirectoryBytes(_installPath);
                    if (uninstall)
                    {
                        if (!_progressIndeterminate && _progressTotal > 0)
                        {
                            double p = 1.0 - (double)bytes / (double)_progressTotal;
                            p = Math.Max(0.01, Math.Min(0.97, p));
                            UiThread(delegate
                            {
                                _progress = p;
                                _statusText = "正在移除程序文件...";
                                Invalidate();
                            });
                        }
                    }
                    else if (!_progressIndeterminate && _progressTotal > 0)
                    {
                        double p = (double)bytes / (double)_progressTotal;
                        p = Math.Max(0.03, Math.Min(0.97, p));
                        UiThread(delegate
                        {
                            _progress = p;
                            _statusText = "正在写入程序文件...";
                            Invalidate();
                        });
                    }
                    Thread.Sleep(160);
                }
                process.WaitForExit();
                int code = process.ExitCode;
                if (code != 0)
                {
                    ShowErrorFromThread((uninstall ? "卸载程序" : "安装程序") + "返回错误代码 " + code + "。", uninstall);
                    return;
                }
                UiThread(delegate
                {
                    _progress = 1.0;
                    _progressIndeterminate = false;
                    _statusText = "正在完成...";
                    Invalidate();
                });
                Thread.Sleep(340);
                UiThread(delegate { CompleteOperation(uninstall); });
            }
            catch (Win32Exception ex)
            {
                if (ex.NativeErrorCode == 1223)
                {
                    ShowErrorFromThread("已取消管理员授权，" + (uninstall ? "卸载" : "安装") + "未开始。", uninstall);
                }
                else
                {
                    ShowErrorFromThread(ex.Message, uninstall);
                }
            }
            catch (Exception ex)
            {
                ShowErrorFromThread(ex.Message, uninstall);
            }
        }

        private void CompleteOperation(bool uninstall)
        {
            _installing = false;
            if (uninstall) SetPage(InstallerPage.UninstallFinish);
            else SetPage(InstallerPage.Finish);
        }

        private void ShowErrorFromThread(string message, bool uninstall)
        {
            UiThread(delegate
            {
                _installing = false;
                _errorText = message;
                _errorOperation = uninstall ? "uninstall" : "install";
                SetPage(InstallerPage.Error);
            });
        }

        private void UiThread(Action action)
        {
            if (IsDisposed) return;
            try
            {
                if (InvokeRequired)
                {
                    BeginInvoke(action);
                }
                else
                {
                    action();
                }
            }
            catch { /* window is closing */ }
        }

        private static long GetDirectoryBytes(string dir)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return 0;
            long total = 0;
            Stack<string> stack = new Stack<string>();
            stack.Push(dir);
            while (stack.Count > 0)
            {
                string current = stack.Pop();
                try
                {
                    string[] files = Directory.GetFiles(current);
                    for (int i = 0; i < files.Length; i++)
                    {
                        try { total += new FileInfo(files[i]).Length; } catch { }
                    }
                    string[] dirs = Directory.GetDirectories(current);
                    for (int i = 0; i < dirs.Length; i++)
                    {
                        try
                        {
                            FileAttributes attr = File.GetAttributes(dirs[i]);
                            if ((attr & FileAttributes.ReparsePoint) != 0) continue;
                            stack.Push(dirs[i]);
                        }
                        catch { }
                    }
                }
                catch { }
            }
            return total;
        }

        private void FinishAndClose()
        {
            if (_options.Uninstall) { Close(); return; }
            if (_launchApp)
            {
                try
                {
                    if (!string.IsNullOrEmpty(_installPath))
                    {
                        string exe = Path.Combine(_installPath, string.IsNullOrEmpty(_options.ExecutableName) ? "墨印.exe" : _options.ExecutableName);
                        if (File.Exists(exe))
                        {
                            ProcessStartInfo info = new ProcessStartInfo(exe);
                            info.UseShellExecute = true;
                            Process.Start(info);
                        }
                    }
                }
                catch { }
            }
            Close();
        }

        private void OpenHomepage()
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(Homepage);
                info.UseShellExecute = true;
                Process.Start(info);
            }
            catch { }
        }

        private void CloseWindow()
        {
            if (_installing) return;
            Close();
        }

        private void HandleEnter()
        {
            if (_page == InstallerPage.Welcome) SetPage(InstallerPage.License);
            else if (_page == InstallerPage.License) { if (_licenseAgreed) SetPage(InstallerPage.Options); }
            else if (_page == InstallerPage.Options) StartInstall();
            else if (_page == InstallerPage.Finish) FinishAndClose();
            else if (_page == InstallerPage.Error)
            {
                if (_errorOperation == "uninstall") StartUninstall();
                else StartInstall();
            }
            else if (_page == InstallerPage.UninstallConfirm) StartUninstall();
            else if (_page == InstallerPage.UninstallFinish) Close();
        }

        private void HandleEscape()
        {
            if (_installing) return;
            if (_page == InstallerPage.Welcome) CloseWindow();
            else if (_page == InstallerPage.License) SetPage(InstallerPage.Welcome);
            else if (_page == InstallerPage.Options) SetPage(InstallerPage.License);
            else if (_page == InstallerPage.Finish) Close();
            else if (_page == InstallerPage.Error)
            {
                if (_errorOperation == "uninstall") CloseWindow();
                else SetPage(InstallerPage.Options);
            }
            else if (_page == InstallerPage.UninstallConfirm) CloseWindow();
            else if (_page == InstallerPage.UninstallFinish) Close();
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Enter)
            {
                e.Handled = true;
                e.SuppressKeyPress = true;
                HandleEnter();
            }
            else if (e.KeyCode == Keys.Escape)
            {
                e.Handled = true;
                e.SuppressKeyPress = true;
                HandleEscape();
            }
            else if (e.KeyCode == Keys.Space && _page == InstallerPage.License && !_pathBox.Focused)
            {
                e.Handled = true;
                _licenseAgreed = !_licenseAgreed;
                Invalidate();
            }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            HitTarget hit = HitAt(e.Location);
            if (hit != null)
            {
                if (hit.Enabled)
                {
                    _pressedId = hit.Id;
                    Invalidate();
                }
                return;
            }
            if (e.Y <= 48f * _scale)
            {
                ReleaseCapture();
                SendMessage(Handle, 0xA1, new IntPtr(2), IntPtr.Zero);
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            HitTarget hit = HitAt(e.Location);
            string id = hit == null ? null : hit.Id;
            if (id != _hoverId)
            {
                _hoverId = id;
                if (hit == null || !hit.Enabled) Cursor = Cursors.Default;
                else if (id == "path.field") Cursor = Cursors.IBeam;
                else Cursor = Cursors.Hand;
                Invalidate();
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button != MouseButtons.Left) return;
            string pressed = _pressedId;
            _pressedId = null;
            if (pressed == null) { Invalidate(); return; }
            HitTarget hit = HitAt(e.Location);
            if (hit != null && hit.Id == pressed && hit.Enabled && hit.Click != null)
            {
                Invalidate();
                hit.Click();
            }
            else
            {
                Invalidate();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (_hoverId != null)
            {
                _hoverId = null;
                Cursor = Cursors.Default;
                Invalidate();
            }
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            if (_page == InstallerPage.License)
            {
                _licensePane.ScrollBy(-e.Delta * 0.58f);
                return;
            }
            base.OnMouseWheel(e);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (_installing)
            {
                e.Cancel = true;
                return;
            }
            base.OnFormClosing(e);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            if (_animTimer != null)
            {
                _animTimer.Stop();
                _animTimer.Dispose();
            }
            foreach (KeyValuePair<string, Font> pair in _fonts)
            {
                if (pair.Value != null) pair.Value.Dispose();
            }
            _fonts.Clear();
            if (_icon != null) _icon.Dispose();
            base.OnFormClosed(e);
        }

        internal void RenderPreview(string dir)
        {
            Directory.CreateDirectory(dir);
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-30000, -30000);
            ShowInTaskbar = false;
            Show();
            Application.DoEvents();

            _licenseAgreed = false;
            SetPage(InstallerPage.Welcome);
            Application.DoEvents();
            SavePreview(dir, "installer-welcome.png");

            SetPage(InstallerPage.License);
            _licenseAgreed = false;
            Invalidate();
            Application.DoEvents();
            SavePreview(dir, "installer-license.png");

            _licenseAgreed = true;
            Invalidate();
            Application.DoEvents();
            SavePreview(dir, "installer-license-agreed.png");

            SetPage(InstallerPage.Options);
            Application.DoEvents();
            SavePreview(dir, "installer-options.png");

            _installing = true;
            _progressIndeterminate = false;
            _progress = 0.62;
            _statusText = "正在写入程序文件...";
            SetPage(InstallerPage.Progress);
            Application.DoEvents();
            SavePreview(dir, "installer-progress.png");

            _installing = false;
            _progress = 1.0;
            SetPage(InstallerPage.Finish);
            Application.DoEvents();
            SavePreview(dir, "installer-finish.png");

            _mode = InstallMode.CurrentUser;
            _installPath = DefaultPath(_mode);
            SetPage(InstallerPage.UninstallConfirm);
            Application.DoEvents();
            SavePreview(dir, "installer-uninstall-confirm.png");

            _installing = true;
            _progressIndeterminate = false;
            _progress = 0.43;
            _statusText = "正在移除程序文件...";
            SetPage(InstallerPage.UninstallProgress);
            Application.DoEvents();
            SavePreview(dir, "installer-uninstall-progress.png");

            _installing = false;
            SetPage(InstallerPage.UninstallFinish);
            Application.DoEvents();
            SavePreview(dir, "installer-uninstall-finish.png");

            Close();
        }

        private void SavePreview(string dir, string fileName)
        {
            Refresh();
            using (Bitmap bitmap = new Bitmap(Width, Height))
            {
                DrawToBitmap(bitmap, new Rectangle(0, 0, Width, Height));
                bitmap.Save(Path.Combine(dir, fileName), ImageFormat.Png);
            }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Fonts.Init();
            LaunchOptions options = LaunchOptions.Parse(args);
            if (!string.IsNullOrEmpty(options.PreviewDir))
            {
                using (InstallerForm preview = new InstallerForm(options))
                {
                    preview.RenderPreview(options.PreviewDir);
                }
                return;
            }
            Application.Run(new InstallerForm(options));
        }
    }
}
