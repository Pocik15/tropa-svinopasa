// Тропа свинопаса 3D — лаунчер (мультяшный стиль, анимации).
// Проверяет версию на GitHub, при обновлении качает новую игру и запускает её.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

class LauncherForm : Form
{
    const string Repo = "Pocik15/tropa-svinopasa";
    const string GameExe = "Tropa-Svinopasa-Portable.exe";
    static readonly string BaseDir = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string GamePath = Path.Combine(BaseDir, GameExe);
    static readonly string VersionPath = Path.Combine(BaseDir, "version.txt");
    const string VersionUrl = "https://github.com/" + Repo + "/releases/latest/download/version.json";
    const string GameUrl = "https://github.com/" + Repo + "/releases/latest/download/" + GameExe;

    const int W = 560, H = 330;

    string status = "Запускаюсь...";
    string verText = "v?";
    float progress = -1f; // <0 — прогресс-бар скрыт
    volatile bool busy = false;

    readonly Font fTitle = new Font("Segoe UI", 21f, FontStyle.Bold, GraphicsUnit.Point);
    readonly Font fStatus = new Font("Segoe UI", 13f, FontStyle.Regular, GraphicsUnit.Point);
    readonly Font fPlay = new Font("Segoe UI", 19f, FontStyle.Bold, GraphicsUnit.Point);
    readonly Font fFoot = new Font("Segoe UI", 13f, FontStyle.Bold, GraphicsUnit.Point);
    readonly Font fVer = new Font("Segoe UI", 12f, FontStyle.Bold, GraphicsUnit.Point);

    readonly Rectangle playR = new Rectangle((W - 280) / 2, 170, 280, 54);
    readonly Rectangle updR = new Rectangle(24, H - 34, 190, 24);

    bool hPlay, dPlay, hUpd;
    // анимационные состояния (текущее -> целевое)
    float playScale = 1f, playTarget = 1f;
    float glowA = 0f, glowT = 0f;
    float upLine = 0f, upLineT = 0f;
    float barFill = 0f;
    float cloud1x = 40, cloud2x = 444;

    readonly System.Windows.Forms.Timer anim = new System.Windows.Forms.Timer();

    LauncherForm()
    {
        Text = "Тропа свинопаса 3D — лаунчер";
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        MinimizeBox = true;
        StartPosition = FormStartPosition.CenterScreen;
        DoubleBuffered = true;
        KeyPreview = true;
        ClientSize = new Size(W, H);
        Icon = MakePigIcon();

        Paint += OnPaintEx;
        MouseMove += OnMouseMoveEx;
        MouseDown += OnMouseDownEx;
        MouseUp += OnMouseUpEx;
        MouseLeave += delegate { hPlay = hUpd = false; dPlay = false; ApplyTargets(); };
        KeyDown += delegate(object s, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Enter) StartGame();
            if (e.KeyCode == Keys.Escape) Close();
        };

        anim.Interval = 33;
        anim.Tick += OnAnimTick;
        anim.Start();

        Load += delegate { CheckUpdates(); };
    }

    Icon MakePigIcon()
    {
        using (var bmp = new Bitmap(32, 32))
        {
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                using (var b = new SolidBrush(Color.FromArgb(0xb0, 0x3a, 0x66)))
                {
                    g.FillPolygon(b, new[] { new Point(7, 11), new Point(11, 2), new Point(15, 9) });
                    g.FillPolygon(b, new[] { new Point(25, 11), new Point(21, 2), new Point(17, 9) });
                }
                using (var b = new SolidBrush(Color.FromArgb(0xf0, 0x78, 0xa8)))
                    g.FillEllipse(b, 4, 6, 24, 22);
                using (var b = new SolidBrush(Color.FromArgb(45, 30, 25)))
                {
                    g.FillEllipse(b, 10, 12, 3, 5);
                    g.FillEllipse(b, 19, 12, 3, 5);
                }
                using (var b = new SolidBrush(Color.FromArgb(0xd9, 0x4f, 0x7d)))
                    g.FillEllipse(b, 10, 17, 12, 9);
                using (var b = new SolidBrush(Color.FromArgb(0x8f, 0x2b, 0x52)))
                {
                    g.FillEllipse(b, 13, 20, 2, 3);
                    g.FillEllipse(b, 17, 20, 2, 3);
                }
            }
            return Icon.FromHandle(bmp.GetHicon());
        }
    }

    // ---------- анимация ----------

    void ApplyTargets()
    {
        playTarget = hPlay ? 1.06f : 1f;
        glowT = hPlay ? 70f : 0f;
        upLineT = hUpd ? 1f : 0f;
    }

    void OnAnimTick(object s, EventArgs e)
    {
        // облака плывут всегда
        cloud1x += 0.22f;
        if (cloud1x > W + 60) cloud1x = -120;
        cloud2x += 0.12f;
        if (cloud2x > W + 60) cloud2x = -90;

        playScale += (playTarget - playScale) * 0.22f;
        glowA += (glowT - glowA) * 0.18f;
        upLine += (upLineT - upLine) * 0.2f;
        float barT = progress < 0 ? 0f : progress;
        barFill += (barT - barFill) * 0.3f;
        Invalidate();
    }

    // ---------- отрисовка ----------

    static GraphicsPath RoundRect(RectangleF r, float rad)
    {
        var p = new GraphicsPath();
        float d = rad * 2;
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    void Cloud(Graphics g, float x, float y, int w, int alpha)
    {
        int h = w * 20 / 74;
        using (var b = new SolidBrush(Color.FromArgb(alpha, 255, 255, 255)))
        {
            g.FillEllipse(b, x, y, w, h);
            g.FillEllipse(b, x + w * 0.16f, y - h * 0.75f, w * 0.42f, h * 1.5f);
            g.FillEllipse(b, x + w * 0.55f, y - h * 0.5f, w * 0.30f, h * 1.1f);
        }
    }

    void OnPaintEx(object s, PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

        // небо
        using (var sky = new LinearGradientBrush(new Rectangle(0, 0, W, H),
            Color.FromArgb(0x79, 0xc4, 0xf2), Color.FromArgb(0xa8, 0xdd, 0xf5), LinearGradientMode.Vertical))
            g.FillRectangle(sky, 0, 0, W, H);

        // солнце
        using (var path = new GraphicsPath())
        {
            path.AddEllipse(W - 84, 10, 66, 66);
            using (var pg = new PathGradientBrush(path))
            {
                pg.CenterColor = Color.FromArgb(255, 0xff, 0xf3, 0xb0);
                pg.SurroundColors = new[] { Color.FromArgb(0, 0xff, 0xd7, 0x5e) };
                g.FillPath(pg, path);
            }
        }
        using (var b = new SolidBrush(Color.FromArgb(0xff, 0xd7, 0x5e)))
            g.FillEllipse(b, W - 68, 26, 34, 34);

        Cloud(g, cloud1x, 46, 84, 235);
        Cloud(g, cloud2x, 100, 58, 205);

        // трава
        int gy = H - 64;
        using (var gr = new LinearGradientBrush(new Rectangle(0, gy, W, 64),
            Color.FromArgb(0x8f, 0xce, 0x6a), Color.FromArgb(0x6d, 0xae, 0x4e), LinearGradientMode.Vertical))
            g.FillRectangle(gr, 0, gy, W, H - gy);
        using (var b = new SolidBrush(Color.FromArgb(0x5a, 0x96, 0x40)))
            g.FillRectangle(b, 0, gy, W, 3);
        using (var b = new SolidBrush(Color.FromArgb(90, 0x4a, 0x86, 0x38)))
            for (int x = 8; x < W; x += 26)
            {
                int bx = x + (x * 7) % 11 - 5;
                int bh = 6 + (x * 13) % 7;
                g.FillPolygon(b, new[] { new Point(bx, H), new Point(bx + 4, H - bh), new Point(bx + 8, H) });
            }
        using (var wB = new SolidBrush(Color.White))
        using (var yB = new SolidBrush(Color.FromArgb(0xff, 0xd7, 0x5e)))
            for (int x = 60; x < W - 30; x += 137)
            {
                int dx = x + (x * 3) % 23;
                int dy2 = gy + 16 + (x * 5) % 26;
                g.FillEllipse(wB, dx - 4, dy2 - 4, 8, 8);
                g.FillEllipse(yB, dx - 2, dy2 - 2, 4, 4);
            }

        // деревянная вывеска с названием
        string title = "ТРОПА СВИНОПАСА 3D";
        SizeF ts = g.MeasureString(title, fTitle);
        int sw = (int)ts.Width + 56, sh = 52;
        Rectangle sr = new Rectangle((W - sw) / 2, 34, sw, sh);
        using (var p = RoundRect(new Rectangle(sr.X, sr.Y + 5, sr.Width, sr.Height), 12))
        using (var b = new SolidBrush(Color.FromArgb(110, 0x4a, 0x2e, 0x0f)))
            g.FillPath(b, p);
        using (var p = RoundRect(sr, 12))
        {
            using (var lg = new LinearGradientBrush(sr, Color.FromArgb(0x9a, 0x67, 0x28),
                Color.FromArgb(0x7a, 0x4e, 0x1c), LinearGradientMode.Vertical))
                g.FillPath(lg, p);
            using (var pen = new Pen(Color.FromArgb(0x5c, 0x3a, 0x15), 3))
                g.DrawPath(pen, p);
        }
        using (var b = new SolidBrush(Color.FromArgb(0x4a, 0x2e, 0x0f)))
        {
            g.FillEllipse(b, sr.X + 9, sr.Y + 9, 5, 5);
            g.FillEllipse(b, sr.Right - 14, sr.Y + 9, 5, 5);
            g.FillEllipse(b, sr.X + 9, sr.Bottom - 14, 5, 5);
            g.FillEllipse(b, sr.Right - 14, sr.Bottom - 14, 5, 5);
        }
        using (var b = new SolidBrush(Color.FromArgb(0x5c, 0x3a, 0x15)))
            g.DrawString(title, fTitle, b, sr.X + (sr.Width - ts.Width) / 2 + 1, sr.Y + (sr.Height - ts.Height) / 2 + 2);
        using (var b = new SolidBrush(Color.FromArgb(0xff, 0xf3, 0xd6)))
            g.DrawString(title, fTitle, b, sr.X + (sr.Width - ts.Width) / 2, sr.Y + (sr.Height - ts.Height) / 2);

        // статус-табличка
        SizeF ss = g.MeasureString(status, fStatus);
        int cw = (int)ss.Width + 40, ch = 32;
        Rectangle cr = new Rectangle((W - cw) / 2, 104, cw, ch);
        using (var p = RoundRect(new Rectangle(cr.X, cr.Y + 2, cr.Width, cr.Height), ch / 2f))
        using (var b = new SolidBrush(Color.FromArgb(40, 0, 0, 0)))
            g.FillPath(b, p);
        using (var p = RoundRect(cr, ch / 2f))
        using (var b = new SolidBrush(Color.FromArgb(235, 255, 255, 255)))
            g.FillPath(b, p);
        using (var b = new SolidBrush(Color.FromArgb(0x4a, 0x5a, 0x3a)))
            g.DrawString(status, fStatus, b, cr.X + 20, cr.Y + (ch - ss.Height) / 2);

        // прогресс-бар (плавное заполнение + остаток в статусе)
        if (progress >= 0)
        {
            int fw = Math.Max((int)(260 * barFill), 18);
            Rectangle pr = new Rectangle((W - 260) / 2, 148, 260, 9);
            using (var p = RoundRect(pr, 4.5f))
            using (var b = new SolidBrush(Color.FromArgb(140, 255, 255, 255)))
                g.FillPath(b, p);
            Rectangle fr = new Rectangle(pr.X, pr.Y, fw, pr.Height);
            using (var p = RoundRect(fr, 4.5f))
            using (var b = new SolidBrush(Color.FromArgb(0xe0, 0x55, 0x88)))
                g.FillPath(b, p);
        }

        // кнопка ИГРАТЬ (масштаб + свечение при наведении, продавливание при клике)
        int bw = (int)(playR.Width * playScale);
        int bhh = (int)(playR.Height * playScale);
        Rectangle bs = new Rectangle(playR.X + (playR.Width - bw) / 2, playR.Y + (playR.Height - bhh) / 2, bw, bhh);
        bool pressed = dPlay && hPlay;
        int dy = pressed ? 3 : 0;
        Rectangle edge = new Rectangle(bs.X, bs.Y + dy, bs.Width, bs.Height - dy);
        Rectangle body = new Rectangle(bs.X, bs.Y + dy, bs.Width, bs.Height - dy - 5);
        if (glowA > 1f)
            using (var p = RoundRect(new Rectangle(bs.X - 6, bs.Y - 6 + dy, bs.Width + 12, bs.Height + 12), 30f))
            using (var b = new SolidBrush(Color.FromArgb((int)glowA / 2, 0xf0, 0x78, 0xa8)))
                g.FillPath(b, p);
        using (var pFull = RoundRect(edge, 27f))
        {
            using (var b = new SolidBrush(Color.FromArgb(0xb0, 0x3a, 0x66)))
                g.FillPath(b, pFull);
            using (var pBody = RoundRect(body, 24f))
            using (var lg = new LinearGradientBrush(body,
                hPlay ? Color.FromArgb(0xff, 0x86, 0xb8) : Color.FromArgb(0xf0, 0x78, 0xa8),
                hPlay ? Color.FromArgb(0xea, 0x63, 0x96) : Color.FromArgb(0xe0, 0x55, 0x88),
                LinearGradientMode.Vertical))
                g.FillPath(lg, pBody);
            using (var pen = new Pen(Color.FromArgb(0xb0, 0x3a, 0x66), 3))
                g.DrawPath(pen, pFull);
        }
        string pt = "ИГРАТЬ";
        SizeF pw = g.MeasureString(pt, fPlay);
        int snW = 22, gap = 10;
        int total = (int)pw.Width + snW + gap;
        int sx = body.X + (body.Width - total) / 2;
        int sy = body.Y + (body.Height - 15) / 2;
        using (var b = new SolidBrush(Color.FromArgb(0xb0, 0x3a, 0x66)))
            g.FillEllipse(b, sx, sy, snW, 15);
        using (var b = new SolidBrush(Color.FromArgb(0x8f, 0x2b, 0x52)))
        {
            g.FillEllipse(b, sx + 5, sy + 5, 4, 6);
            g.FillEllipse(b, sx + 13, sy + 5, 4, 6);
        }
        float tx = sx + snW + gap;
        float ty = body.Y + (body.Height - pw.Height) / 2;
        using (var b = new SolidBrush(Color.FromArgb(150, 0x8f, 0x2b, 0x52)))
            g.DrawString(pt, fPlay, b, tx, ty + 2);
        using (var b = new SolidBrush(Color.White))
            g.DrawString(pt, fPlay, b, tx, ty);
        if (busy)
            using (var p = RoundRect(edge, 27f))
            using (var b = new SolidBrush(Color.FromArgb(110, 235, 235, 225)))
                g.FillPath(b, p);

        // низ: обновления + версия
        string ut = "Проверить обновления";
        SizeF us = g.MeasureString(ut, fFoot);
        using (var b = new SolidBrush(Color.FromArgb(80, 0, 0, 0)))
            g.DrawString(ut, fFoot, b, updR.X, updR.Y + 1);
        using (var b = new SolidBrush(hUpd ? Color.White : Color.FromArgb(235, 255, 255, 255)))
            g.DrawString(ut, fFoot, b, updR.X, updR.Y);
        if (upLine > 0.02f)
            using (var pen = new Pen(Color.White, 1.6f))
                g.DrawLine(pen, updR.X + 1, updR.Bottom - 4, updR.X + 1 + (int)(us.Width * upLine), updR.Bottom - 4);

        SizeF vs = g.MeasureString(verText, fVer);
        Rectangle vr = new Rectangle(W - 24 - (int)vs.Width - 20, H - 36, (int)vs.Width + 20, 24);
        using (var p = RoundRect(vr, 12f))
        using (var b = new SolidBrush(Color.FromArgb(60, 0, 0, 0)))
            g.FillPath(b, p);
        using (var b = new SolidBrush(Color.White))
            g.DrawString(verText, fVer, b, vr.X + 10, vr.Y + 3);
    }

    // ---------- мышь ----------

    void OnMouseMoveEx(object s, MouseEventArgs e)
    {
        bool p = playR.Contains(e.Location) && !busy;
        bool u = updR.Contains(e.Location);
        if (p != hPlay || u != hUpd)
        {
            hPlay = p; hUpd = u;
            ApplyTargets();
            Invalidate();
        }
        Cursor = (p || u) ? Cursors.Hand : Cursors.Default;
    }

    void OnMouseDownEx(object s, MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        if (playR.Contains(e.Location) && !busy) { dPlay = true; Invalidate(); }
    }

    void OnMouseUpEx(object s, MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        bool wasDown = dPlay;
        dPlay = false;
        Invalidate();
        if (updR.Contains(e.Location)) { CheckUpdates(); return; }
        if (wasDown && playR.Contains(e.Location) && !busy) StartGame();
    }

    // ---------- логика ----------

    void Ui(Action a)
    {
        try { Invoke((MethodInvoker)delegate { a(); Invalidate(); }); } catch { }
    }

    string ReadLocalVersion()
    {
        try { return File.ReadAllText(VersionPath).Trim(); } catch { return ""; }
    }

    static string GetLatestVersion()
    {
        using (var wc = new WebClient())
        {
            wc.Headers["User-Agent"] = "svinopas-launcher";
            string json = wc.DownloadString(VersionUrl);
            int i = json.IndexOf("\"version\"");
            if (i < 0) throw new Exception("Некорректный version.json");
            int q1 = json.IndexOf('"', i + 9);
            int q2 = json.IndexOf('"', q1 + 1);
            return json.Substring(q1 + 1, q2 - q1 - 1);
        }
    }

    void CheckUpdates()
    {
        if (busy) return;
        busy = true;
        hPlay = false;
        ApplyTargets();
        Ui(delegate { status = "Проверяю обновления..."; progress = -1f; });
        var t = new Thread(delegate()
        {
            try
            {
                string latest = GetLatestVersion();
                string local = ReadLocalVersion();
                if (local == latest && File.Exists(GamePath))
                {
                    Ui(delegate
                    {
                        status = "У тебя последняя версия: " + latest;
                        verText = "v" + latest;
                        busy = false;
                    });
                    return;
                }
                Ui(delegate
                {
                    status = "Качаю версию " + latest + " (около 110 МБ)...";
                    if (local != "") verText = "v" + local;
                    progress = 0f;
                });
                using (var wc = new WebClient())
                {
                    wc.Headers["User-Agent"] = "svinopas-launcher";
                    var done = new ManualResetEvent(false);
                    Exception err = null;
                    int lastPct = -1;
                    wc.DownloadProgressChanged += (s2, e2) =>
                    {
                        int pct = e2.ProgressPercentage;
                        if (pct == lastPct) return;
                        lastPct = pct;
                        double remMb = e2.TotalBytesToReceive > 0
                            ? (e2.TotalBytesToReceive - e2.BytesReceived) / 1048576.0 : -1;
                        Ui(delegate
                        {
                            status = remMb >= 0
                                ? string.Format("Качаю... {0}%  ·  осталось {1:0.0} МБ", pct, remMb)
                                : string.Format("Качаю... {0}%", pct);
                            progress = pct / 100f;
                        });
                    };
                    wc.DownloadFileCompleted += (s2, e2) =>
                    {
                        err = e2.Error;
                        done.Set();
                    };
                    string tmp = GamePath + ".download";
                    if (File.Exists(tmp)) File.Delete(tmp);
                    wc.DownloadFileAsync(new Uri(GameUrl), tmp);
                    done.WaitOne();
                    if (err != null) throw err;
                    if (File.Exists(GamePath)) File.Delete(GamePath);
                    File.Move(tmp, GamePath);
                    File.WriteAllText(VersionPath, latest);
                    Ui(delegate
                    {
                        status = "Готово! Версия " + latest + ". Жми ИГРАТЬ.";
                        verText = "v" + latest;
                        progress = -1f;
                        busy = false;
                    });
                }
            }
            catch (Exception ex)
            {
                Ui(delegate
                {
                    progress = -1f;
                    if (File.Exists(GamePath))
                    {
                        status = "Нет связи с GitHub — можно играть в текущую версию.";
                    }
                    else
                    {
                        status = "Ошибка: " + ex.Message + " Проверь интернет и нажми «Проверить обновления».";
                    }
                    busy = false;
                });
            }
        });
        t.IsBackground = true;
        t.Start();
    }

    void StartGame()
    {
        if (busy) return;
        if (!File.Exists(GamePath)) { CheckUpdates(); return; }
        try
        {
            Process.Start(new ProcessStartInfo(GamePath) { WorkingDirectory = BaseDir });
            Close();
        }
        catch (Exception ex)
        {
            MessageBox.Show("Не запустилось: " + ex.Message);
        }
    }

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [STAThread]
    static void Main()
    {
        SetProcessDPIAware();
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        Application.EnableVisualStyles();
        Application.Run(new LauncherForm());
    }
}
