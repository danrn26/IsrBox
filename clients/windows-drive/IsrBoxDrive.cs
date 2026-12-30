// IsrBox Drive for Windows — Native WebDAV Network Drive Client (C# 5.0 / .NET Framework 4.x)
// Compiles natively on Windows 10/11 via built-in csc.exe (zero external build tools required).
// Mounts IsrBox WebDAV (/webdav/) as a real local Windows drive via WinFsp + rclone (zero ads, no 50MB limit).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace IsrBoxDrive
{
    internal static class Program
    {
        private static Mutex _singleInstanceMutex;

        [STAThread]
        private static void Main(string[] args)
        {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls12;

            // If launched elevated (Run as Administrator), Windows hides mounted WinFsp drives from Explorer.
            // Relaunch once via explorer.exe so it runs in the normal Desktop session (safe if UAC is off via stamp).
            try
            {
                WindowsPrincipal wp = new WindowsPrincipal(WindowsIdentity.GetCurrent());
                if (wp.IsInRole(WindowsBuiltInRole.Administrator))
                {
                    string stamp = Path.Combine(Path.GetTempPath(), "isrbox_drive_deelevate.stamp");
                    bool recent = File.Exists(stamp) && (DateTime.UtcNow - File.GetLastWriteTimeUtc(stamp)).TotalSeconds < 6;
                    if (!recent)
                    {
                        File.WriteAllText(stamp, "1");
                        string winExplorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
                        Process.Start(winExplorer, "\"" + Application.ExecutablePath + "\"");
                        return;
                    }
                }
            }
            catch { }

            bool createdNew;
            _singleInstanceMutex = new Mutex(true, "Local\\IsrBoxDriveSingleInstanceMutex", out createdNew);
            if (!createdNew)
            {
                NativeMethods.BroadcastShowMessage();
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            bool startMinimized = false;
            if (args != null)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    if (string.Equals(args[i], "--minimized", StringComparison.OrdinalIgnoreCase))
                    {
                        startMinimized = true;
                    }
                }
            }

            Application.Run(new MainForm(startMinimized));
            GC.KeepAlive(_singleInstanceMutex);
        }
    }

    internal static class NativeMethods
    {
        public const int HWND_BROADCAST = 0xffff;
        public const uint SHCNE_DRIVEADD = 0x00000100;
        public const uint SHCNE_DRIVEREMOVED = 0x00000080;
        public const uint SHCNF_PATHW = 0x0005;
        public static readonly int WM_SHOWME = RegisterWindowMessage("WM_ISRBOX_DRIVE_SHOWME");

        [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
        private static extern int RegisterWindowMessage(string lpString);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool DestroyIcon(IntPtr hIcon);

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern void SHChangeNotify(uint wEventId, uint uFlags, string dwItem1, IntPtr dwItem2);

        public static void BroadcastShowMessage()
        {
            PostMessage((IntPtr)HWND_BROADCAST, WM_SHOWME, IntPtr.Zero, IntPtr.Zero);
        }

        public static void NotifyDriveChanged(string driveRoot, bool added)
        {
            try
            {
                SHChangeNotify(added ? SHCNE_DRIVEADD : SHCNE_DRIVEREMOVED, SHCNF_PATHW, driveRoot, IntPtr.Zero);
            }
            catch { }
        }
    }

    public class DriveConfig
    {
        public string server_url { get; set; }
        public string share_path { get; set; }
        public string username { get; set; }
        public string password_dpapi { get; set; }
        public string drive_letter { get; set; }
        public bool read_only { get; set; }
        public bool auto_mount { get; set; }
        public bool start_with_windows { get; set; }
        public string lang { get; set; }

        public DriveConfig()
        {
            server_url = "https://";
            share_path = "/";
            username = "";
            password_dpapi = "";
            drive_letter = "Z";
            read_only = false;
            auto_mount = true;
            start_with_windows = false;
            lang = "fr";
        }
    }

    internal static class CryptoHelper
    {
        public static string Protect(string plain)
        {
            if (string.IsNullOrEmpty(plain)) return "";
            try
            {
                byte[] data = Encoding.UTF8.GetBytes(plain);
                byte[] enc = ProtectedData.Protect(data, null, DataProtectionScope.CurrentUser);
                return Convert.ToBase64String(enc);
            }
            catch
            {
                return "";
            }
        }

        public static string Unprotect(string b64)
        {
            if (string.IsNullOrEmpty(b64)) return "";
            try
            {
                byte[] enc = Convert.FromBase64String(b64);
                byte[] data = ProtectedData.Unprotect(enc, null, DataProtectionScope.CurrentUser);
                return Encoding.UTF8.GetString(data);
            }
            catch
            {
                return "";
            }
        }
    }

    internal static class IconFactory
    {
        public static Icon CreateShieldIcon(Color bgColor, Color dotColor)
        {
            using (Bitmap bmp = new Bitmap(32, 32))
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);

                using (GraphicsPath path = RoundedRect(new Rectangle(2, 2, 28, 28), 7))
                using (SolidBrush br = new SolidBrush(bgColor))
                {
                    g.FillPath(br, path);
                }

                // Draw clean drive glyph
                using (SolidBrush wb = new SolidBrush(Color.White))
                {
                    g.FillRectangle(wb, 7, 17, 18, 7);
                    g.FillPolygon(wb, new Point[] { new Point(9, 15), new Point(23, 15), new Point(20, 9), new Point(12, 9) });
                }
                using (SolidBrush db = new SolidBrush(bgColor))
                {
                    g.FillEllipse(db, 19, 19, 3, 3);
                }
                // Status dot
                using (SolidBrush sb = new SolidBrush(dotColor))
                using (Pen sp = new Pen(Color.FromArgb(15, 23, 42), 1.5f))
                {
                    g.FillEllipse(sb, 21, 2, 9, 9);
                    g.DrawEllipse(sp, 21, 2, 9, 9);
                }

                IntPtr hIcon = bmp.GetHicon();
                try
                {
                    return (Icon)Icon.FromHandle(hIcon).Clone();
                }
                finally
                {
                    NativeMethods.DestroyIcon(hIcon);
                }
            }
        }

        private static GraphicsPath RoundedRect(Rectangle b, int r)
        {
            GraphicsPath p = new GraphicsPath();
            int d = r * 2;
            p.AddArc(b.X, b.Y, d, d, 180, 90);
            p.AddArc(b.Right - d, b.Y, d, d, 270, 90);
            p.AddArc(b.Right - d, b.Bottom - d, d, d, 0, 90);
            p.AddArc(b.X, b.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
    }

    internal class MainForm : Form
    {
        private readonly string _appDir;
        private readonly string _binDir;
        private readonly string _configPath;
        private readonly string _cacheDir;
        private DriveConfig _cfg;

        private Process _rcloneProc;
        private bool _isMounted;
        private bool _isConnecting;
        private bool _allowRealClose;
        private bool _startMinimized;

        // UI controls
        private Label _lblTitle;
        private Label _lblSubtitle;
        private Label _lblStatusPill;
        private Label _lblDeps;
        private Button _btnInstallDeps;
        private ComboBox _cbLang;

        private Label _lblServer;
        private TextBox _txtServer;
        private Label _lblScope;
        private ComboBox _cbScope;
        private Label _lblUser;
        private TextBox _txtUser;
        private Label _lblPass;
        private TextBox _txtPass;
        private Button _btnTogglePass;
        private Label _lblDrive;
        private ComboBox _cbDrive;

        private CheckBox _chkReadOnly;
        private CheckBox _chkAutoMount;
        private CheckBox _chkStartWin;

        private Button _btnConnect;
        private Button _btnOpenDrive;
        private Button _btnTest;
        private Button _btnLogsToggle;
        private TextBox _txtLogs;

        private NotifyIcon _tray;
        private ToolStripMenuItem _miOpen;
        private ToolStripMenuItem _miToggle;
        private ToolStripMenuItem _miShow;
        private ToolStripMenuItem _miExit;
        private Icon _iconOff;
        private Icon _iconOn;
        private Icon _iconBusy;

        // Colors (IsrBox dark theme)
        private static readonly Color BgMain = Color.FromArgb(15, 23, 42);
        private static readonly Color BgCard = Color.FromArgb(30, 41, 59);
        private static readonly Color BgInput = Color.FromArgb(15, 23, 42);
        private static readonly Color FgText = Color.FromArgb(241, 245, 249);
        private static readonly Color FgMuted = Color.FromArgb(148, 163, 184);
        private static readonly Color AccentBlue = Color.FromArgb(37, 99, 235);
        private static readonly Color AccentGreen = Color.FromArgb(16, 185, 129);
        private static readonly Color AccentRed = Color.FromArgb(220, 38, 38);
        private static readonly Color AccentAmber = Color.FromArgb(245, 158, 11);

        public MainForm(bool startMinimized)
        {
            _startMinimized = startMinimized;
            _appDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "IsrBoxDrive");
            _binDir = Path.Combine(_appDir, "bin");
            _cacheDir = Path.Combine(_appDir, "cache");
            _configPath = Path.Combine(_appDir, "config.json");
            Directory.CreateDirectory(_appDir);
            Directory.CreateDirectory(_binDir);
            Directory.CreateDirectory(_cacheDir);

            _cfg = LoadConfig();
            _iconOff = IconFactory.CreateShieldIcon(Color.FromArgb(51, 65, 85), Color.FromArgb(148, 163, 184));
            _iconOn = IconFactory.CreateShieldIcon(AccentBlue, AccentGreen);
            _iconBusy = IconFactory.CreateShieldIcon(AccentBlue, AccentAmber);

            BuildUI();
            BuildTray();
            ApplyConfigToUI();
            ApplyLanguage();
            RefreshDepsStatus();

            SystemEvents.SessionEnding += OnSessionEnding;
            Application.ApplicationExit += OnApplicationExit;

            this.Shown += OnFormShown;
        }

        private string Tr(string fr, string en, string es)
        {
            string l = (_cfg != null && !string.IsNullOrEmpty(_cfg.lang)) ? _cfg.lang.ToLowerInvariant() : "fr";
            if (l == "en") return en;
            if (l == "es") return es;
            return fr;
        }

        private void BuildUI()
        {
            this.Text = "IsrBox Drive";
            this.Icon = _iconOn;
            this.BackColor = BgMain;
            this.ForeColor = FgText;
            this.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            this.FormBorderStyle = FormBorderStyle.FixedSingle;
            this.MaximizeBox = false;
            this.StartPosition = FormStartPosition.CenterScreen;
            this.ClientSize = new Size(520, 505);

            // Header bar
            Panel hdr = new Panel();
            hdr.BackColor = BgCard;
            hdr.Bounds = new Rectangle(0, 0, 520, 68);
            this.Controls.Add(hdr);

            _lblTitle = new Label();
            _lblTitle.Text = "IsrBox Drive";
            _lblTitle.Font = new Font("Segoe UI", 14f, FontStyle.Bold);
            _lblTitle.ForeColor = FgText;
            _lblTitle.Bounds = new Rectangle(18, 10, 210, 26);
            hdr.Controls.Add(_lblTitle);

            _lblSubtitle = new Label();
            _lblSubtitle.Font = new Font("Segoe UI", 8.5f, FontStyle.Regular);
            _lblSubtitle.ForeColor = FgMuted;
            _lblSubtitle.Bounds = new Rectangle(18, 38, 280, 18);
            hdr.Controls.Add(_lblSubtitle);

            _lblStatusPill = new Label();
            _lblStatusPill.TextAlign = ContentAlignment.MiddleCenter;
            _lblStatusPill.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
            _lblStatusPill.BackColor = Color.FromArgb(51, 65, 85);
            _lblStatusPill.ForeColor = FgText;
            _lblStatusPill.Bounds = new Rectangle(305, 20, 140, 26);
            hdr.Controls.Add(_lblStatusPill);

            _cbLang = new ComboBox();
            _cbLang.DropDownStyle = ComboBoxStyle.DropDownList;
            _cbLang.BackColor = BgInput;
            _cbLang.ForeColor = FgText;
            _cbLang.FlatStyle = FlatStyle.Flat;
            _cbLang.Items.AddRange(new object[] { "FR", "EN", "ES" });
            _cbLang.Bounds = new Rectangle(453, 21, 50, 24);
            _cbLang.SelectedIndexChanged += delegate
            {
                if (_cbLang.SelectedItem != null)
                {
                    _cfg.lang = _cbLang.SelectedItem.ToString().ToLowerInvariant();
                    ApplyLanguage();
                    SaveConfig();
                }
            };
            hdr.Controls.Add(_cbLang);

            // Dependency bar
            Panel depBar = new Panel();
            depBar.BackColor = BgCard;
            depBar.Bounds = new Rectangle(16, 80, 488, 42);
            this.Controls.Add(depBar);

            _lblDeps = new Label();
            _lblDeps.Bounds = new Rectangle(12, 11, 315, 20);
            _lblDeps.ForeColor = FgMuted;
            depBar.Controls.Add(_lblDeps);

            _btnInstallDeps = MakeButton("", AccentBlue, new Rectangle(334, 7, 144, 28));
            _btnInstallDeps.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
            _btnInstallDeps.Click += delegate { InstallDependenciesAsync(false); };
            depBar.Controls.Add(_btnInstallDeps);

            // Main config card
            Panel card = new Panel();
            card.BackColor = BgCard;
            card.Bounds = new Rectangle(16, 134, 488, 284);
            this.Controls.Add(card);

            int y = 14;
            _lblServer = MakeFieldLabel(card, 14, y, 220);
            _txtServer = MakeTextBox(card, 14, y + 20, 315);

            _lblScope = MakeFieldLabel(card, 338, y, 136);
            _cbScope = new ComboBox();
            _cbScope.DropDownStyle = ComboBoxStyle.DropDownList;
            _cbScope.BackColor = BgInput;
            _cbScope.ForeColor = FgText;
            _cbScope.FlatStyle = FlatStyle.Flat;
            _cbScope.Items.AddRange(new object[] { "/", "/Home/", "/Public/" });
            _cbScope.Bounds = new Rectangle(338, y + 20, 136, 26);
            card.Controls.Add(_cbScope);

            y += 58;
            _lblUser = MakeFieldLabel(card, 14, y, 190);
            _txtUser = MakeTextBox(card, 14, y + 20, 195);

            _lblPass = MakeFieldLabel(card, 218, y, 255);
            _txtPass = MakeTextBox(card, 218, y + 20, 218);
            _txtPass.UseSystemPasswordChar = true;

            _btnTogglePass = MakeButton("Abc", Color.FromArgb(51, 65, 85), new Rectangle(438, y + 19, 36, 26));
            _btnTogglePass.Font = new Font("Segoe UI", 8f, FontStyle.Bold);
            _btnTogglePass.Click += delegate { _txtPass.UseSystemPasswordChar = !_txtPass.UseSystemPasswordChar; };
            card.Controls.Add(_btnTogglePass);

            y += 58;
            _lblDrive = MakeFieldLabel(card, 14, y, 120);
            _cbDrive = new ComboBox();
            _cbDrive.DropDownStyle = ComboBoxStyle.DropDownList;
            _cbDrive.BackColor = BgInput;
            _cbDrive.ForeColor = FgText;
            _cbDrive.FlatStyle = FlatStyle.Flat;
            for (char c = 'Z'; c >= 'E'; c--)
            {
                _cbDrive.Items.Add(c + ":");
            }
            _cbDrive.Bounds = new Rectangle(14, y + 20, 82, 26);
            card.Controls.Add(_cbDrive);

            _chkReadOnly = new CheckBox();
            _chkReadOnly.ForeColor = FgText;
            _chkReadOnly.Bounds = new Rectangle(112, y + 22, 360, 22);
            card.Controls.Add(_chkReadOnly);

            y += 56;
            _chkAutoMount = new CheckBox();
            _chkAutoMount.ForeColor = FgText;
            _chkAutoMount.Bounds = new Rectangle(14, y, 460, 22);
            card.Controls.Add(_chkAutoMount);

            y += 26;
            _chkStartWin = new CheckBox();
            _chkStartWin.ForeColor = FgText;
            _chkStartWin.Bounds = new Rectangle(14, y, 460, 22);
            card.Controls.Add(_chkStartWin);

            // Action row
            _btnConnect = MakeButton("", AccentGreen, new Rectangle(16, 430, 178, 38));
            _btnConnect.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            _btnConnect.Click += delegate { ToggleMount(); };
            this.Controls.Add(_btnConnect);

            _btnOpenDrive = MakeButton("", AccentBlue, new Rectangle(202, 430, 126, 38));
            _btnOpenDrive.Enabled = false;
            _btnOpenDrive.Click += delegate { OpenMountedDrive(); };
            this.Controls.Add(_btnOpenDrive);

            _btnTest = MakeButton("", Color.FromArgb(51, 65, 85), new Rectangle(336, 430, 96, 38));
            _btnTest.Click += delegate { TestConnectionAsync(); };
            this.Controls.Add(_btnTest);

            _btnLogsToggle = MakeButton("Logs", Color.FromArgb(51, 65, 85), new Rectangle(440, 430, 64, 38));
            _btnLogsToggle.Click += delegate { ToggleLogsPanel(); };
            this.Controls.Add(_btnLogsToggle);

            // Collapsible log box
            _txtLogs = new TextBox();
            _txtLogs.Multiline = true;
            _txtLogs.ReadOnly = true;
            _txtLogs.ScrollBars = ScrollBars.Vertical;
            _txtLogs.BackColor = Color.FromArgb(9, 13, 24);
            _txtLogs.ForeColor = Color.FromArgb(203, 213, 225);
            _txtLogs.BorderStyle = BorderStyle.FixedSingle;
            _txtLogs.Font = new Font("Consolas", 8.5f, FontStyle.Regular);
            _txtLogs.Bounds = new Rectangle(16, 480, 488, 145);
            _txtLogs.Visible = false;
            this.Controls.Add(_txtLogs);

            this.FormClosing += OnMainFormClosing;
        }

        private Label MakeFieldLabel(Control parent, int x, int y, int w)
        {
            Label l = new Label();
            l.ForeColor = FgMuted;
            l.Font = new Font("Segoe UI", 8.5f, FontStyle.Regular);
            l.Bounds = new Rectangle(x, y, w, 18);
            parent.Controls.Add(l);
            return l;
        }

        private TextBox MakeTextBox(Control parent, int x, int y, int w)
        {
            TextBox t = new TextBox();
            t.BackColor = BgInput;
            t.ForeColor = FgText;
            t.BorderStyle = BorderStyle.FixedSingle;
            t.Bounds = new Rectangle(x, y, w, 25);
            parent.Controls.Add(t);
            return t;
        }

        private Button MakeButton(string text, Color bg, Rectangle bounds)
        {
            Button b = new Button();
            b.Text = text;
            b.BackColor = bg;
            b.ForeColor = Color.White;
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderSize = 0;
            b.Cursor = Cursors.Hand;
            b.Bounds = bounds;
            return b;
        }

        private void BuildTray()
        {
            ContextMenuStrip cms = new ContextMenuStrip();
            _miOpen = new ToolStripMenuItem();
            _miOpen.Enabled = false;
            _miOpen.Click += delegate { OpenMountedDrive(); };
            cms.Items.Add(_miOpen);

            _miToggle = new ToolStripMenuItem();
            _miToggle.Click += delegate { ToggleMount(); };
            cms.Items.Add(_miToggle);

            cms.Items.Add(new ToolStripSeparator());

            _miShow = new ToolStripMenuItem();
            _miShow.Click += delegate { RestoreWindow(); };
            cms.Items.Add(_miShow);

            _miExit = new ToolStripMenuItem();
            _miExit.Click += delegate
            {
                _allowRealClose = true;
                UnmountDrive(true);
                if (_tray != null) _tray.Visible = false;
                Application.Exit();
            };
            cms.Items.Add(_miExit);

            _tray = new NotifyIcon();
            _tray.Icon = _iconOff;
            _tray.Text = "IsrBox Drive";
            _tray.ContextMenuStrip = cms;
            _tray.Visible = true;
            _tray.DoubleClick += delegate { RestoreWindow(); };
        }

        private void ToggleLogsPanel()
        {
            bool show = !_txtLogs.Visible;
            _txtLogs.Visible = show;
            this.ClientSize = new Size(520, show ? 640 : 505);
        }

        private void AppendLog(string msg)
        {
            string line = "[" + DateTime.Now.ToString("HH:mm:ss") + "] " + msg + Environment.NewLine;
            if (this.InvokeRequired)
            {
                try { this.BeginInvoke(new Action<string>(AppendLog), msg); } catch { }
                return;
            }
            if (_txtLogs != null && !_txtLogs.IsDisposed)
            {
                _txtLogs.AppendText(line);
            }
        }

        private void ApplyLanguage()
        {
            _lblSubtitle.Text = Tr("Lecteur reseau HTTPS securise (sans pub)", "Secure HTTPS Network Drive (ad-free)", "Unidad de red HTTPS segura (sin anuncios)");
            _lblServer.Text = Tr("URL du serveur WebDAV", "WebDAV Server URL", "URL del servidor WebDAV");
            _lblScope.Text = Tr("Dossier", "Folder", "Carpeta");
            _lblUser.Text = Tr("Utilisateur Samba", "Samba Username", "Usuario Samba");
            _lblPass.Text = Tr("Mot de passe (ou Mot de passe d'application)", "Password (or App Password if 2FA)", "Contrasena (o clave de aplicacion)");
            _lblDrive.Text = Tr("Lecteur", "Drive", "Unidad");
            _chkReadOnly.Text = Tr("Mode lecture seule", "Read-only mode", "Modo solo lectura");
            _chkAutoMount.Text = Tr("Monter automatiquement au lancement d'IsrBox Drive", "Auto-mount when IsrBox Drive starts", "Montar automaticamente al iniciar");
            _chkStartWin.Text = Tr("Demarrer automatiquement avec Windows (barre des taches)", "Start automatically with Windows (system tray)", "Iniciar automaticamente con Windows");
            _btnOpenDrive.Text = Tr("Ouvrir", "Open", "Abrir") + " " + SelectedDriveLetter() + ":";
            _btnTest.Text = Tr("Tester", "Test", "Probar");
            _btnInstallDeps.Text = Tr("Installer moteurs", "Install engines", "Instalar motores");
            _miShow.Text = Tr("Afficher IsrBox Drive", "Show IsrBox Drive", "Mostrar IsrBox Drive");
            _miExit.Text = Tr("Quitter (demonter)", "Exit (unmount)", "Salir (desmontar)");
            UpdateMountVisuals();
            RefreshDepsStatus();
        }

        private void UpdateMountVisuals()
        {
            if (this.InvokeRequired)
            {
                try { this.BeginInvoke(new Action(UpdateMountVisuals)); } catch { }
                return;
            }
            string dl = SelectedDriveLetter() + ":";
            if (_isConnecting)
            {
                _lblStatusPill.Text = Tr("Connexion...", "Connecting...", "Conectando...");
                _lblStatusPill.BackColor = AccentAmber;
                _btnConnect.Text = Tr("Annuler", "Cancel", "Cancelar");
                _btnConnect.BackColor = AccentRed;
                _btnOpenDrive.Enabled = false;
                _miOpen.Enabled = false;
                _miToggle.Text = Tr("Deconnecter", "Disconnect", "Desconectar");
                _tray.Icon = _iconBusy;
                _tray.Text = "IsrBox Drive - " + Tr("Connexion...", "Connecting...", "Conectando...");
            }
            else if (_isMounted)
            {
                _lblStatusPill.Text = Tr("Connecte", "Connected", "Conectado") + " (" + dl + ")";
                _lblStatusPill.BackColor = AccentGreen;
                _btnConnect.Text = Tr("Deconnecter", "Disconnect", "Desconectar") + " (" + dl + ")";
                _btnConnect.BackColor = AccentRed;
                _btnOpenDrive.Text = Tr("Ouvrir", "Open", "Abrir") + " " + dl;
                _btnOpenDrive.Enabled = true;
                _miOpen.Text = Tr("Ouvrir le lecteur", "Open drive", "Abrir unidad") + " " + dl;
                _miOpen.Enabled = true;
                _miToggle.Text = Tr("Deconnecter", "Disconnect", "Desconectar") + " (" + dl + ")";
                _tray.Icon = _iconOn;
                _tray.Text = "IsrBox Drive (" + dl + ") - " + Tr("Connecte", "Connected", "Conectado");
            }
            else
            {
                _lblStatusPill.Text = Tr("Deconnecte", "Disconnected", "Desconectado");
                _lblStatusPill.BackColor = Color.FromArgb(51, 65, 85);
                _btnConnect.Text = Tr("Connecter", "Connect", "Conectar") + " (" + dl + ")";
                _btnConnect.BackColor = AccentGreen;
                _btnOpenDrive.Text = Tr("Ouvrir", "Open", "Abrir") + " " + dl;
                _btnOpenDrive.Enabled = false;
                _miOpen.Text = Tr("Ouvrir le lecteur", "Open drive", "Abrir unidad") + " " + dl;
                _miOpen.Enabled = false;
                _miToggle.Text = Tr("Connecter", "Connect", "Conectar") + " (" + dl + ")";
                _tray.Icon = _iconOff;
                _tray.Text = "IsrBox Drive - " + Tr("Deconnecte", "Disconnected", "Desconectado");
            }
            SetInputsEnabled(!_isMounted && !_isConnecting);
        }

        private void SetInputsEnabled(bool enabled)
        {
            _txtServer.Enabled = enabled;
            _cbScope.Enabled = enabled;
            _txtUser.Enabled = enabled;
            _txtPass.Enabled = enabled;
            _cbDrive.Enabled = enabled;
            _chkReadOnly.Enabled = enabled;
        }

        private string SelectedDriveLetter()
        {
            if (_cbDrive != null && _cbDrive.SelectedItem != null)
            {
                string s = _cbDrive.SelectedItem.ToString().Trim().TrimEnd(':');
                if (s.Length == 1) return s.ToUpperInvariant();
            }
            return string.IsNullOrEmpty(_cfg.drive_letter) ? "Z" : _cfg.drive_letter.Substring(0, 1).ToUpperInvariant();
        }

        private DriveConfig LoadConfig()
        {
            JavaScriptSerializer js = new JavaScriptSerializer();
            // Seed from installer directory if first run
            string exeDirCfg = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "config.json");
            if (!File.Exists(_configPath) && File.Exists(exeDirCfg))
            {
                try { File.Copy(exeDirCfg, _configPath, true); } catch { }
            }
            if (File.Exists(_configPath))
            {
                try
                {
                    string raw = File.ReadAllText(_configPath, Encoding.UTF8);
                    DriveConfig c = js.Deserialize<DriveConfig>(raw);
                    if (c != null) return c;
                }
                catch { }
            }
            return new DriveConfig();
        }

        private void SaveConfig()
        {
            try
            {
                _cfg.server_url = (_txtServer.Text ?? "").Trim();
                _cfg.share_path = (_cbScope.SelectedItem != null) ? _cbScope.SelectedItem.ToString() : "/";
                _cfg.username = (_txtUser.Text ?? "").Trim();
                _cfg.password_dpapi = CryptoHelper.Protect(_txtPass.Text ?? "");
                _cfg.drive_letter = SelectedDriveLetter();
                _cfg.read_only = _chkReadOnly.Checked;
                _cfg.auto_mount = _chkAutoMount.Checked;
                _cfg.start_with_windows = _chkStartWin.Checked;

                JavaScriptSerializer js = new JavaScriptSerializer();
                File.WriteAllText(_configPath, js.Serialize(_cfg), Encoding.UTF8);
                UpdateStartupRegistry(_cfg.start_with_windows);
            }
            catch (Exception ex)
            {
                AppendLog("Config save error: " + ex.Message);
            }
        }

        private void ApplyConfigToUI()
        {
            _txtServer.Text = string.IsNullOrEmpty(_cfg.server_url) ? "https://" : _cfg.server_url;
            int scIdx = _cbScope.Items.IndexOf(string.IsNullOrEmpty(_cfg.share_path) ? "/" : _cfg.share_path);
            _cbScope.SelectedIndex = scIdx >= 0 ? scIdx : 0;
            _txtUser.Text = _cfg.username ?? "";
            _txtPass.Text = CryptoHelper.Unprotect(_cfg.password_dpapi);

            string dl = (string.IsNullOrEmpty(_cfg.drive_letter) ? "Z" : _cfg.drive_letter.Substring(0, 1).ToUpperInvariant()) + ":";
            int dIdx = _cbDrive.Items.IndexOf(dl);
            _cbDrive.SelectedIndex = dIdx >= 0 ? dIdx : 0;

            _chkReadOnly.Checked = _cfg.read_only;
            _chkAutoMount.Checked = _cfg.auto_mount;
            _chkStartWin.Checked = _cfg.start_with_windows;

            string lg = (string.IsNullOrEmpty(_cfg.lang) ? "FR" : _cfg.lang).ToUpperInvariant();
            int lIdx = _cbLang.Items.IndexOf(lg);
            _cbLang.SelectedIndex = lIdx >= 0 ? lIdx : 0;
        }

        private void UpdateStartupRegistry(bool enable)
        {
            try
            {
                using (RegistryKey rk = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
                {
                    if (rk == null) return;
                    if (enable)
                    {
                        rk.SetValue("IsrBoxDrive", "\"" + Application.ExecutablePath + "\" --minimized");
                    }
                    else
                    {
                        if (rk.GetValue("IsrBoxDrive") != null) rk.DeleteValue("IsrBoxDrive", false);
                    }
                }
            }
            catch (Exception ex)
            {
                AppendLog("Startup registry error: " + ex.Message);
            }
        }

        // ==================== DEPENDENCIES (WinFsp + rclone) ====================

        private string FindRclonePath()
        {
            string local = Path.Combine(_binDir, "rclone.exe");
            if (File.Exists(local)) return local;
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            string[] dirs = pathEnv.Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
            for (int i = 0; i < dirs.Length; i++)
            {
                try
                {
                    string cand = Path.Combine(dirs[i].Trim(), "rclone.exe");
                    if (File.Exists(cand)) return cand;
                }
                catch { }
            }
            return null;
        }

        private bool IsWinFspInstalled()
        {
            string[] paths = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"WinFsp\bin\winfsp-x64.dll"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"WinFsp\bin\winfsp-x64.dll"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"WinFsp\bin\winfsp-x86.dll")
            };
            for (int i = 0; i < paths.Length; i++)
            {
                if (File.Exists(paths[i])) return true;
            }
            try
            {
                using (RegistryKey rk = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\WinFsp"))
                {
                    if (rk != null) return true;
                }
                using (RegistryKey rk2 = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WinFsp"))
                {
                    if (rk2 != null) return true;
                }
            }
            catch { }
            return false;
        }

        private void RefreshDepsStatus()
        {
            if (this.InvokeRequired)
            {
                try { this.BeginInvoke(new Action(RefreshDepsStatus)); } catch { }
                return;
            }
            bool hasRclone = FindRclonePath() != null;
            bool hasWinFsp = IsWinFspInstalled();
            _lblDeps.Text = "WinFsp: " + (hasWinFsp ? "OK" : "Manquant") + "   |   rclone: " + (hasRclone ? "OK" : "Manquant");
            _lblDeps.ForeColor = (hasRclone && hasWinFsp) ? AccentGreen : AccentAmber;
            _btnInstallDeps.Visible = !(hasRclone && hasWinFsp);
        }

        private void InstallDependenciesAsync(bool mountAfter)
        {
            _btnInstallDeps.Enabled = false;
            if (!_txtLogs.Visible) ToggleLogsPanel();
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    if (FindRclonePath() == null)
                    {
                        AppendLog(Tr("Telechargement de rclone (officiel)...", "Downloading official rclone...", "Descargando rclone oficial..."));
                        DownloadAndExtractRclone();
                        AppendLog("rclone OK: " + Path.Combine(_binDir, "rclone.exe"));
                    }
                    if (!IsWinFspInstalled())
                    {
                        AppendLog(Tr("Installation de WinFsp (pilote disque Windows)...", "Installing WinFsp (Windows filesystem driver)...", "Instalando WinFsp..."));
                        InstallWinFsp();
                    }
                    RefreshDepsStatus();
                    if (FindRclonePath() != null && IsWinFspInstalled())
                    {
                        AppendLog(Tr("Moteurs prets !", "Engines ready!", "Motores listos!"));
                        if (mountAfter)
                        {
                            this.BeginInvoke(new Action(StartMount));
                        }
                    }
                    else
                    {
                        AppendLog(Tr("Installation WinFsp incomplete. Verifiez la fenetre d'autorisation Windows.", "WinFsp installation incomplete. Please accept the Windows prompt.", "Instalacion de WinFsp incompleta."));
                    }
                }
                catch (Exception ex)
                {
                    AppendLog("ERROR: " + ex.Message);
                }
                finally
                {
                    try { this.BeginInvoke(new Action(delegate { _btnInstallDeps.Enabled = true; RefreshDepsStatus(); })); } catch { }
                }
            });
        }

        private void DownloadAndExtractRclone()
        {
            string zipUrl = Environment.Is64BitOperatingSystem
                ? "https://downloads.rclone.org/rclone-current-windows-amd64.zip"
                : "https://downloads.rclone.org/rclone-current-windows-386.zip";
            string tmpZip = Path.Combine(_appDir, "rclone_dl.zip");
            string tmpDir = Path.Combine(_appDir, "rclone_tmp");
            if (File.Exists(tmpZip)) File.Delete(tmpZip);
            if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, true);

            using (WebClient wc = new WebClient())
            {
                wc.Headers.Add("User-Agent", "IsrBoxDrive/1.0");
                wc.DownloadFile(zipUrl, tmpZip);
            }
            ZipFile.ExtractToDirectory(tmpZip, tmpDir);
            string[] found = Directory.GetFiles(tmpDir, "rclone.exe", SearchOption.AllDirectories);
            if (found.Length == 0) throw new Exception("rclone.exe not found inside archive.");
            File.Copy(found[0], Path.Combine(_binDir, "rclone.exe"), true);
            try { File.Delete(tmpZip); } catch { }
            try { Directory.Delete(tmpDir, true); } catch { }
        }

        private void InstallWinFsp()
        {
            // Method 1: winget (built into Windows 10/11)
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("winget", "install -e --id WinFsp.WinFsp --silent --accept-package-agreements --accept-source-agreements");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                using (Process p = Process.Start(psi))
                {
                    p.WaitForExit(180000);
                }
                if (IsWinFspInstalled()) return;
            }
            catch { }

            // Method 2: Download official MSI from GitHub latest release and run msiexec (UAC prompt)
            AppendLog(Tr("Telechargement de WinFsp depuis GitHub...", "Downloading WinFsp MSI from GitHub...", "Descargando WinFsp MSI desde GitHub..."));
            string msiUrl = null;
            using (WebClient wc = new WebClient())
            {
                wc.Headers.Add("User-Agent", "IsrBoxDrive/1.0");
                string json = wc.DownloadString("https://api.github.com/repos/winfsp/winfsp/releases/latest");
                Match m = Regex.Match(json, "\"browser_download_url\"\\s*:\\s*\"(https://[^\"]+\\.msi)\"");
                if (m.Success) msiUrl = m.Groups[1].Value;
            }
            if (string.IsNullOrEmpty(msiUrl))
            {
                throw new Exception("Could not locate WinFsp MSI download URL. Install WinFsp from https://winfsp.dev");
            }
            string msiPath = Path.Combine(_appDir, "winfsp-setup.msi");
            using (WebClient wc2 = new WebClient())
            {
                wc2.Headers.Add("User-Agent", "IsrBoxDrive/1.0");
                wc2.DownloadFile(msiUrl, msiPath);
            }
            ProcessStartInfo msi = new ProcessStartInfo("msiexec.exe", "/i \"" + msiPath + "\" /qb");
            msi.UseShellExecute = true;
            using (Process p2 = Process.Start(msi))
            {
                p2.WaitForExit(180000);
            }
            try { File.Delete(msiPath); } catch { }
        }

        // ==================== CONNECTION TEST & MOUNT ====================

        private string BuildEffectiveWebdavUrl()
        {
            string baseU = (_txtServer.Text ?? "").Trim().TrimEnd('/');
            string scope = (_cbScope.SelectedItem != null) ? _cbScope.SelectedItem.ToString().Trim() : "/";
            if (scope == "/" || string.IsNullOrEmpty(scope)) return baseU + "/";
            return baseU + "/" + scope.Trim('/') + "/";
        }

        private void TestConnectionAsync()
        {
            SaveConfig();
            string url = BuildEffectiveWebdavUrl();
            string user = (_txtUser.Text ?? "").Trim();
            string pass = _txtPass.Text ?? "";
            if (string.IsNullOrEmpty(url) || !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || string.IsNullOrEmpty(user) || string.IsNullOrEmpty(pass))
            {
                MessageBox.Show(Tr("Veuillez renseigner l'URL, l'utilisateur et le mot de passe.", "Please enter URL, username and password.", "Introduce URL, usuario y contrasena."), "IsrBox Drive", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            _btnTest.Enabled = false;
            AppendLog("Test PROPFIND -> " + url);
            ThreadPool.QueueUserWorkItem(delegate
            {
                string resultMsg;
                MessageBoxIcon icon = MessageBoxIcon.Information;
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                    req.Method = "PROPFIND";
                    req.Headers.Add("Depth", "0");
                    req.Timeout = 10000;
                    string tok = Convert.ToBase64String(Encoding.UTF8.GetBytes(user + ":" + pass));
                    req.Headers.Add("Authorization", "Basic " + tok);
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    {
                        resultMsg = Tr("Connexion WebDAV reussie ! (HTTP ", "WebDAV connection successful! (HTTP ", "Conexion WebDAV exitosa! (HTTP ") + (int)resp.StatusCode + ")";
                    }
                }
                catch (WebException wex)
                {
                    HttpWebResponse hr = wex.Response as HttpWebResponse;
                    if (hr != null && (int)hr.StatusCode == 401)
                    {
                        resultMsg = Tr("Authentification refusee (401). Verifiez votre mot de passe — ou creez un Mot de passe d'application si la 2FA est activee.", "Authentication failed (401). Check your password — or create an App Password if 2FA is enabled.", "Autenticacion rechazada (401). Comprueba tu contrasena o usa una clave de aplicacion si 2FA esta activa.");
                    }
                    else
                    {
                        resultMsg = "Erreur: " + wex.Message;
                    }
                    icon = MessageBoxIcon.Error;
                }
                catch (Exception ex)
                {
                    resultMsg = "Erreur: " + ex.Message;
                    icon = MessageBoxIcon.Error;
                }
                AppendLog(resultMsg);
                try
                {
                    this.BeginInvoke(new Action(delegate
                    {
                        _btnTest.Enabled = true;
                        MessageBox.Show(this, resultMsg, "IsrBox Drive", MessageBoxButtons.OK, icon);
                    }));
                }
                catch { }
            });
        }

        private void ToggleMount()
        {
            if (_isMounted || _isConnecting)
            {
                UnmountDrive(false);
            }
            else
            {
                StartMount();
            }
        }

        private void StartMount()
        {
            SaveConfig();
            string url = BuildEffectiveWebdavUrl();
            string user = (_txtUser.Text ?? "").Trim();
            string pass = _txtPass.Text ?? "";
            string dl = SelectedDriveLetter();

            if (string.IsNullOrEmpty(url) || !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || string.IsNullOrEmpty(user) || string.IsNullOrEmpty(pass))
            {
                MessageBox.Show(this, Tr("Veuillez renseigner l'URL, l'utilisateur et le mot de passe.", "Please enter URL, username and password.", "Introduce URL, usuario y contrasena."), "IsrBox Drive", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            if (FindRclonePath() == null || !IsWinFspInstalled())
            {
                DialogResult dr = MessageBox.Show(
                    this,
                    Tr("WinFsp et/ou rclone (gratuits, open-source, sans pub) doivent etre installes une seule fois pour monter un disque local Windows.\n\nInstaller automatiquement maintenant ?", "WinFsp and/or rclone (free, open-source, ad-free) are required once to mount a local Windows drive.\n\nInstall automatically now?", "WinFsp y/o rclone son necesarios una sola vez para montar un disco local.\n\nInstalar automaticamente ahora?"),
                    "IsrBox Drive",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question
                );
                if (dr == DialogResult.Yes)
                {
                    InstallDependenciesAsync(true);
                }
                return;
            }

            if (Directory.Exists(dl + ":\\"))
            {
                MessageBox.Show(this, Tr("La lettre de lecteur " + dl + ": est deja utilisee. Choisissez une autre lettre.", "Drive letter " + dl + ": is already in use. Please choose another letter.", "La unidad " + dl + ": ya esta en uso."), "IsrBox Drive", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            _isConnecting = true;
            UpdateMountVisuals();
            AppendLog(Tr("Montage de ", "Mounting ", "Montando ") + url + " -> " + dl + ":");

            bool ro = _chkReadOnly.Checked;
            string rclonePath = FindRclonePath();

            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string obscuredPass = ObscureRclonePassword(rclonePath, pass);
                    string cleanUser = Regex.Replace(user, @"[^a-zA-Z0-9._-]", "");
                    string volName = string.IsNullOrEmpty(cleanUser) ? "IsrBox" : ("IsrBox_" + cleanUser);
                    StringBuilder args = new StringBuilder();
                    args.Append("mount isrbox: ").Append(dl).Append(": ");
                    args.Append("--vfs-cache-mode full ");
                    args.Append("--vfs-cache-max-age 1h ");
                    args.Append("--vfs-cache-max-size 2G ");
                    args.Append("--vfs-read-chunk-size 16M ");
                    args.Append("--dir-cache-time 30s ");
                    args.Append("--cache-dir \"").Append(_cacheDir).Append("\" ");
                    args.Append("--volname \"").Append(volName).Append("\" ");
                    args.Append("--no-console ");
                    args.Append("--links ");
                    args.Append("--log-level NOTICE ");
                    if (ro) args.Append("--read-only ");

                    ProcessStartInfo psi = new ProcessStartInfo(rclonePath, args.ToString());
                    psi.UseShellExecute = false;
                    psi.CreateNoWindow = true;
                    psi.RedirectStandardOutput = true;
                    psi.RedirectStandardError = true;
                    psi.EnvironmentVariables["RCLONE_CONFIG"] = "NUL";
                    psi.EnvironmentVariables["RCLONE_CONFIG_ISRBOX_TYPE"] = "webdav";
                    psi.EnvironmentVariables["RCLONE_CONFIG_ISRBOX_URL"] = url;
                    psi.EnvironmentVariables["RCLONE_CONFIG_ISRBOX_VENDOR"] = "other";
                    psi.EnvironmentVariables["RCLONE_CONFIG_ISRBOX_USER"] = user;
                    psi.EnvironmentVariables["RCLONE_CONFIG_ISRBOX_PASS"] = obscuredPass;

                    Process proc = new Process();
                    proc.StartInfo = psi;
                    proc.EnableRaisingEvents = true;
                    proc.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                    {
                        if (!string.IsNullOrEmpty(e.Data)) AppendLog(e.Data);
                    };
                    proc.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
                    {
                        if (!string.IsNullOrEmpty(e.Data)) AppendLog(e.Data);
                    };
                    proc.Exited += delegate
                    {
                        _isMounted = false;
                        _isConnecting = false;
                        NativeMethods.NotifyDriveChanged(dl + ":\\", false);
                        AppendLog(Tr("Lecteur deconnecte.", "Drive disconnected.", "Unidad desconectada."));
                        UpdateMountVisuals();
                    };

                    proc.Start();
                    proc.BeginOutputReadLine();
                    proc.BeginErrorReadLine();
                    _rcloneProc = proc;

                    // Wait up to 15s for the Windows drive letter to appear
                    bool appeared = false;
                    for (int i = 0; i < 60; i++)
                    {
                        if (proc.HasExited) break;
                        if (Directory.Exists(dl + ":\\"))
                        {
                            appeared = true;
                            break;
                        }
                        Thread.Sleep(250);
                    }

                    if (appeared)
                    {
                        _isConnecting = false;
                        _isMounted = true;
                        NativeMethods.NotifyDriveChanged(dl + ":\\", true);
                        try
                        {
                            string[] entries = Directory.GetFileSystemEntries(dl + ":\\");
                            List<string> names = new List<string>();
                            for (int k = 0; k < entries.Length && k < 6; k++)
                            {
                                names.Add(Path.GetFileName(entries[k]));
                            }
                            AppendLog(Tr("Contenu visible sur " + dl + ": -> ", "Visible on " + dl + ": -> ", "Visible en " + dl + ": -> ") + (names.Count > 0 ? string.Join(", ", names.ToArray()) : "(vide)"));
                        }
                        catch (Exception exList)
                        {
                            AppendLog("Listing warning: " + exList.Message);
                        }
                        AppendLog(Tr("Lecteur " + dl + ": monte avec succes !", "Drive " + dl + ": mounted successfully!", "Unidad " + dl + ": montada con exito!"));
                        UpdateMountVisuals();
                        if (_tray != null)
                        {
                            try
                            {
                                _tray.ShowBalloonTip(2500, "IsrBox Drive", Tr("Lecteur " + dl + ": connecte !", "Drive " + dl + ": connected!", "Unidad " + dl + ": conectada!"), ToolTipIcon.Info);
                            }
                            catch { }
                        }
                    }
                    else
                    {
                        UnmountDrive(true);
                        AppendLog(Tr("Echec du montage. Verifiez l'identifiant/mot de passe ou ouvrez les Logs.", "Mount failed. Check credentials or open Logs.", "Fallo el montaje. Revisa credenciales o Logs."));
                        this.BeginInvoke(new Action(delegate
                        {
                            if (!_txtLogs.Visible) ToggleLogsPanel();
                        }));
                    }
                }
                catch (Exception ex)
                {
                    UnmountDrive(true);
                    AppendLog("Mount error: " + ex.Message);
                }
            });
        }

        private string ObscureRclonePassword(string rclonePath, string plainPass)
        {
            ProcessStartInfo psi = new ProcessStartInfo(rclonePath, "obscure -");
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardInput = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            using (Process p = Process.Start(psi))
            {
                p.StandardInput.Write(plainPass);
                p.StandardInput.Close();
                string res = (p.StandardOutput.ReadToEnd() ?? "").Trim();
                p.WaitForExit(10000);
                if (p.ExitCode != 0 || string.IsNullOrEmpty(res))
                {
                    throw new Exception("rclone obscure failed.");
                }
                return res;
            }
        }

        private void UnmountDrive(bool silent)
        {
            Process p = _rcloneProc;
            _rcloneProc = null;
            if (p != null)
            {
                try
                {
                    if (!p.HasExited) p.Kill();
                }
                catch { }
                try { p.Dispose(); } catch { }
            }
            _isMounted = false;
            _isConnecting = false;
            if (!silent) UpdateMountVisuals();
        }

        private void OpenMountedDrive()
        {
            string root = SelectedDriveLetter() + ":\\";
            if (Directory.Exists(root))
            {
                try { Process.Start("explorer.exe", root); } catch { }
            }
        }

        // ==================== LIFECYCLE & TRAY ====================

        private void OnFormShown(object sender, EventArgs e)
        {
            if (_startMinimized)
            {
                this.Hide();
            }
            if (_cfg.auto_mount && !string.IsNullOrEmpty(_txtUser.Text) && !string.IsNullOrEmpty(_txtPass.Text) && FindRclonePath() != null && IsWinFspInstalled())
            {
                StartMount();
            }
        }

        private void RestoreWindow()
        {
            this.Show();
            this.WindowState = FormWindowState.Normal;
            this.Activate();
        }

        private void OnMainFormClosing(object sender, FormClosingEventArgs e)
        {
            SaveConfig();
            if (!_allowRealClose && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                this.Hide();
                if (_tray != null)
                {
                    try
                    {
                        _tray.ShowBalloonTip(2000, "IsrBox Drive", Tr("Continue en arriere-plan dans la barre des taches.", "Running in the background in the system tray.", "Ejecutandose en segundo plano."), ToolTipIcon.Info);
                    }
                    catch { }
                }
                return;
            }
            UnmountDrive(true);
            if (_tray != null) _tray.Visible = false;
        }

        private void OnSessionEnding(object sender, SessionEndingEventArgs e)
        {
            _allowRealClose = true;
            UnmountDrive(true);
        }

        private void OnApplicationExit(object sender, EventArgs e)
        {
            UnmountDrive(true);
            if (_tray != null)
            {
                _tray.Visible = false;
                _tray.Dispose();
            }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == NativeMethods.WM_SHOWME)
            {
                RestoreWindow();
            }
            base.WndProc(ref m);
        }
    }
}
