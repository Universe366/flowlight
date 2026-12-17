using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace FlowlightInstallerUi
{
    internal static class Program
    {
        internal const string InstallRegistryKey = @"Software\f389ffb1-8dd6-5680-bb62-d966fd8aaa4e";
        internal const string UninstallRegistryKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\f389ffb1-8dd6-5680-bb62-d966fd8aaa4e";
        private static bool _forceRun;

        [STAThread]
        public static int Main(string[] args)
        {
            _forceRun = args.Any(a => string.Equals(a, "--force-run", StringComparison.OrdinalIgnoreCase));
            if (args.Any(a => string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase)))
            {
                return InstallSilent(args);
            }

            var app = new System.Windows.Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            var window = new InstallerWindow();
            app.Run(window);
            return 0;
        }

        internal static bool ForceRun { get { return _forceRun; } }

        internal static string GetVersion()
        {
            try
            {
                var v = Assembly.GetExecutingAssembly().GetName().Version;
                if (v != null) return v.Major + "." + v.Minor + "." + v.Build;
            }
            catch { }
            return "0.0.0";
        }

        internal static bool IsAppRunning()
        {
            var names = new[] { "流光", "Flowlight", "Shizi", "拾字", "liuguang" };
            foreach (var name in names)
            {
                try
                {
                    var processes = Process.GetProcessesByName(name);
                    foreach (var process in processes)
                    {
                        try
                        {
                            if (!process.HasExited) return true;
                        }
                        finally
                        {
                            process.Dispose();
                        }
                    }
                }
                catch { }
            }
            return false;
        }

        internal static bool CloseRunningApp()
        {
            var names = new[] { "流光", "Flowlight", "Shizi", "拾字", "liuguang" };
            for (var round = 0; round < 2; round += 1)
            {
                if (!IsAppRunning()) break;
                foreach (var name in names)
                {
                    try
                    {
                        foreach (var process in Process.GetProcessesByName(name))
                        {
                            try
                            {
                                if (process.HasExited) continue;
                                process.CloseMainWindow();
                                if (!process.WaitForExit(1200))
                                {
                                    process.Kill();
                                    process.WaitForExit(3000);
                                }
                            }
                            catch { }
                            finally { process.Dispose(); }
                        }
                    }
                    catch { }
                }
                try { System.Threading.Thread.Sleep(400); } catch { }
            }
            if (IsAppRunning())
            {
                foreach (var name in names)
                {
                    try
                    {
                        using (var process = Process.Start(new ProcessStartInfo
                        {
                            FileName = Path.Combine(Environment.SystemDirectory, "taskkill.exe"),
                            Arguments = "/F /T /IM \"" + name + ".exe\"",
                            UseShellExecute = false,
                            CreateNoWindow = true,
                            WindowStyle = ProcessWindowStyle.Hidden
                        }))
                        {
                            if (process != null) process.WaitForExit(5000);
                        }
                    }
                    catch { }
                }
                try { System.Threading.Thread.Sleep(600); } catch { }
            }
            return !IsAppRunning();
        }

        internal static string InstallDirFromArgs(string[] args)
        {
            foreach (var arg in args)
            {
                if (arg.StartsWith("/D=", StringComparison.OrdinalIgnoreCase))
                {
                    var value = arg.Substring(3).Trim().Trim('"').TrimEnd('\\');
                    if (!string.IsNullOrWhiteSpace(value)) return value;
                }
            }
            return null;
        }

        internal static void EnsureShortcut(string linkPath, string targetPath)
        {
            if (!File.Exists(targetPath)) return;
            var parent = Path.GetDirectoryName(linkPath);
            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            var shell = Activator.CreateInstance(shellType);
            if (shell == null) return;
            var shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { linkPath });
            if (shortcut == null) return;
            var type = shortcut.GetType();
            type.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
            type.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { Path.GetDirectoryName(targetPath) });
            type.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "流光 — 网页、字幕与笔记的随身工作台" });
            type.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath + ",0" });
            type.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            SetShortcutAppUserModelId(linkPath, "com.shizi.desktop");
        }

        [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IPropertyStore
        {
            void GetCount(out uint cProps);
            void GetAt(uint iProp, out PROPERTYKEY pkey);
            void GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
            void SetValue(ref PROPERTYKEY key, ref PROPVARIANT pv);
            void Commit();
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PROPERTYKEY
        {
            public Guid fmtid;
            public uint pid;
        }

        [StructLayout(LayoutKind.Explicit)]
        private struct PROPVARIANT
        {
            [FieldOffset(0)] public ushort vt;
            [FieldOffset(8), MarshalAs(UnmanagedType.LPWStr)] public string pwszVal;
        }

        private static readonly Guid PKEY_AppUserModel_ID = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        private static extern IPropertyStore SHGetPropertyStoreFromParsingName(
            [MarshalAs(UnmanagedType.LPWStr)] string pszPath,
            IntPtr pbc,
            uint flags,
            [In] ref Guid riid);

        private static void SetShortcutAppUserModelId(string linkPath, string appId)
        {
            try
            {
                if (!File.Exists(linkPath) || string.IsNullOrEmpty(appId)) return;
                var iid = typeof(IPropertyStore).GUID;
                var store = SHGetPropertyStoreFromParsingName(linkPath, IntPtr.Zero, 2, ref iid);
                if (store == null) return;
                try
                {
                    var key = new PROPERTYKEY { fmtid = PKEY_AppUserModel_ID, pid = 5 };
                    var value = new PROPVARIANT { vt = 31, pwszVal = appId };
                    store.SetValue(ref key, ref value);
                    store.Commit();
                }
                finally
                {
                    try { Marshal.ReleaseComObject(store); } catch { }
                }
            }
            catch { }
        }

        private static string GetShortcutAppUserModelId(string linkPath)
        {
            try
            {
                if (!File.Exists(linkPath)) return null;
                var iid = typeof(IPropertyStore).GUID;
                var store = SHGetPropertyStoreFromParsingName(linkPath, IntPtr.Zero, 0, ref iid);
                if (store == null) return null;
                try
                {
                    var key = new PROPERTYKEY { fmtid = PKEY_AppUserModel_ID, pid = 5 };
                    PROPVARIANT value;
                    store.GetValue(ref key, out value);
                    if (value.vt == 31) return value.pwszVal;
                    return null;
                }
                finally
                {
                    try { Marshal.ReleaseComObject(store); } catch { }
                }
            }
            catch { return null; }
        }

        internal static void RemoveStaleAppShortcuts()
        {
            try
            {
                var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                var programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
                var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
                var pinned = Path.Combine(appData, @"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar");
                var links = new[]
                {
                    Path.Combine(desktop, "Electron.lnk"),
                    Path.Combine(programs, "Electron.lnk"),
                    Path.Combine(pinned, "Electron.lnk"),
                    Path.Combine(desktop, "拾字.lnk"),
                    Path.Combine(programs, "拾字.lnk"),
                    Path.Combine(pinned, "拾字.lnk")
                };
                foreach (var link in links)
                {
                    if (!File.Exists(link)) continue;
                    if (string.Equals(GetShortcutAppUserModelId(link), "com.shizi.desktop", StringComparison.OrdinalIgnoreCase))
                    {
                        TryDelete(link);
                    }
                }
            }
            catch { }
        }

        internal static void TryDelete(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        private static Stream OpenResource(string suffix)
        {
            var asm = Assembly.GetExecutingAssembly();
            var name = asm.GetManifestResourceNames().FirstOrDefault(n => n.EndsWith(suffix, StringComparison.OrdinalIgnoreCase));
            if (name == null) throw new InvalidOperationException("安装器资源缺失：" + suffix);
            var stream = asm.GetManifestResourceStream(name);
            if (stream == null) throw new InvalidOperationException("安装器资源无法读取：" + suffix);
            return stream;
        }

        [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
        private static extern int RmStartSession(out uint pSessionHandle, int dwSessionFlags, StringBuilder strSessionKey);

        [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
        private static extern int RmRegisterResources(uint pSessionHandle, uint nFiles, string[] rgsFilenames, uint nApplications, IntPtr rgApplications, uint nServices, string[] rgsServiceNames);

        [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
        private static extern int RmShutdown(uint pSessionHandle, int lActionFlags, IntPtr fnStatus);

        [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
        private static extern int RmEndSession(uint pSessionHandle);

        /// <summary>
        /// 通过 Windows Restart Manager 关闭占用安装目录文件的任何进程（不依赖进程名），
        /// 适用于 Electron 主进程已退出但子进程/其他进程仍持有文件句柄的情况。
        /// </summary>
        private static void CloseProcessesUsingInstallFiles(string installDir)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(installDir) || !Directory.Exists(installDir)) return;
                string self = null;
                try { self = Process.GetCurrentProcess().MainModule == null ? null : Process.GetCurrentProcess().MainModule.FileName; } catch { }
                var files = Directory.GetFiles(installDir, "*", SearchOption.TopDirectoryOnly)
                    .Where(f => self == null || !string.Equals(f, self, StringComparison.OrdinalIgnoreCase))
                    .ToArray();
                if (files.Length == 0) return;
                var key = new StringBuilder(33);
                uint session;
                if (RmStartSession(out session, 0, key) != 0) return;
                try
                {
                    RmRegisterResources(session, (uint)files.Length, files, 0, IntPtr.Zero, 0, null);
                    // RmForceShutdown 会强制关闭占用这些文件的进程。
                    RmShutdown(session, 1, IntPtr.Zero);
                }
                finally
                {
                    RmEndSession(session);
                }
                System.Threading.Thread.Sleep(500);
            }
            catch { }
        }

        internal static void DirectInstall(string installDir, Action<string> progress)
        {
            if (string.IsNullOrWhiteSpace(installDir)) throw new InvalidOperationException("安装位置为空");
            installDir = Path.GetFullPath(installDir);
            Directory.CreateDirectory(installDir);
            CloseProcessesUsingInstallFiles(installDir);
            var fullRoot = installDir.TrimEnd('\\') + "\\";
            if (progress != null) progress("正在复制程序文件…");
            using (var stream = OpenResource("flowlight-app.zip"))
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read, false))
            {
                var total = zip.Entries.Count;
                var index = 0;
                foreach (var entry in zip.Entries)
                {
                    index += 1;
                    var relative = entry.FullName.Replace('/', '\\').TrimStart('\\');
                    if (relative.Length == 0) continue;
                    var destination = Path.GetFullPath(Path.Combine(installDir, relative));
                    if (!destination.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("安装包包含非法路径");
                    if (string.IsNullOrEmpty(entry.Name))
                    {
                        Directory.CreateDirectory(destination);
                        continue;
                    }
                    var parent = Path.GetDirectoryName(destination);
                    if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                    ExtractEntryWithRetry(entry, destination, installDir);
                    if (progress != null && (index % 40 == 0 || index == total)) progress("正在复制文件 " + index + "/" + total + "…");
                }
            }
            if (progress != null) progress("正在写入卸载程序与注册信息…");
            var uninstallerName = "Uninstall 流光.exe";
            var uninstallerPath = Path.Combine(installDir, uninstallerName);
            WriteResourceWithRetry("flowlight-uninstaller.exe", uninstallerPath, installDir);
            TryDelete(Path.Combine(installDir, "Uninstall 流光.inner.exe"));
            TryDelete(Path.Combine(installDir, "resources", "uninstall-helper.bin"));
            var appExe = Path.Combine(installDir, "流光.exe");
            var version = GetVersion();
            using (var key = Registry.CurrentUser.CreateSubKey(InstallRegistryKey))
            {
                key.SetValue("InstallLocation", installDir);
                key.SetValue("KeepShortcuts", "true");
                key.SetValue("ShortcutName", "流光");
            }
            using (var key = Registry.CurrentUser.CreateSubKey(UninstallRegistryKey))
            {
                key.SetValue("DisplayName", "流光 " + version);
                key.SetValue("UninstallString", "\"" + uninstallerPath + "\" /currentuser");
                key.SetValue("QuietUninstallString", "\"" + uninstallerPath + "\" /currentuser /S");
                key.SetValue("DisplayVersion", version);
                key.SetValue("DisplayIcon", appExe + ",0");
                key.SetValue("Publisher", "bsub");
                key.SetValue("Comments", "流光 · 网页、字幕与笔记的随身工作台");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                try
                {
                    long bytes = 0;
                    if (Directory.Exists(installDir))
                    {
                        foreach (var file in Directory.GetFiles(installDir, "*", SearchOption.AllDirectories))
                        {
                            try { bytes += new FileInfo(file).Length; } catch { }
                        }
                    }
                    key.SetValue("EstimatedSize", (int)Math.Min(int.MaxValue, bytes / 1024), RegistryValueKind.DWord);
                }
                catch { }
            }
            var desktop = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "流光.lnk");
            var startMenu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "流光.lnk");
            EnsureShortcut(desktop, appExe);
            EnsureShortcut(startMenu, appExe);
            RemoveStaleAppShortcuts();
            TryDelete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "拾字.lnk"));
            TryDelete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "拾字.lnk"));
            if (progress != null) progress("安装完成");
        }

        private static void ExtractEntryWithRetry(ZipArchiveEntry entry, string destination, string installDir)
        {
            Exception last = null;
            // 流光刚退出时，主进程/GPU 子进程可能还短暂攥着 chrome_100_percent.pak 的内存映射，
            // 此时覆盖会报“访问被拒绝”。原来只等 10 秒就放弃；改成最多等 30 秒，并且每隔
            // 几秒就再次用 Restart Manager 强制关闭占用者，避免一次偶发占用就直接安装失败。
            for (var attempt = 0; attempt < 60; attempt += 1)
            {
                try
                {
                    if (File.Exists(destination))
                    {
                        var attributes = File.GetAttributes(destination);
                        if ((attributes & FileAttributes.ReadOnly) != 0)
                        {
                            File.SetAttributes(destination, attributes & ~FileAttributes.ReadOnly);
                        }
                    }
                    entry.ExtractToFile(destination, true);
                    return;
                }
                catch (IOException ex)
                {
                    last = ex;
                }
                catch (UnauthorizedAccessException ex)
                {
                    last = ex;
                }
                if (attempt % 6 == 0) CloseProcessesUsingInstallFiles(installDir);
                System.Threading.Thread.Sleep(500);
            }
            throw new InvalidOperationException(
                "无法写入安装文件（可能正在被流光占用或目录没有写入权限）：" + destination +
                (last == null ? "" : "；" + last.GetType().Name + ": " + last.Message) +
                "。可以直接再点一次「安装」重试；仍失败请先完全退出流光（含托盘图标），或重启电脑后再装。", last);
        }

        private static void WriteResourceWithRetry(string resourceSuffix, string destination, string installDir)
        {
            Exception last = null;
            for (var attempt = 0; attempt < 60; attempt += 1)
            {
                try
                {
                    using (var stream = OpenResource(resourceSuffix))
                    using (var output = File.Create(destination))
                    {
                        stream.CopyTo(output);
                    }
                    return;
                }
                catch (IOException ex)
                {
                    last = ex;
                }
                catch (UnauthorizedAccessException ex)
                {
                    last = ex;
                }
                if (attempt % 6 == 0) CloseProcessesUsingInstallFiles(installDir);
                System.Threading.Thread.Sleep(500);
            }
            throw new InvalidOperationException("无法写入卸载程序（可能正在被占用或目录没有写入权限）：" + destination + (last == null ? "" : "；" + last.GetType().Name + ": " + last.Message) + "。请再点一次「安装」重试。", last);
        }

        private static string DetectExistingDirForSilent()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(InstallRegistryKey))
                {
                    if (key != null)
                    {
                        var value = Convert.ToString(key.GetValue("InstallLocation"));
                        if (!string.IsNullOrWhiteSpace(value) && Directory.Exists(value)) return value;
                    }
                }
            }
            catch { }
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var candidates = new[]
            {
                Path.Combine(local, "Programs", "Flowlight"),
                Path.Combine(local, "Programs", "流光"),
                Path.Combine(local, "Programs", "Liuguang"),
                Path.Combine(local, "Programs", "shizi"),
                Path.Combine(local, "Flowlight")
            };
            foreach (var candidate in candidates)
            {
                try { if (File.Exists(Path.Combine(candidate, "流光.exe"))) return candidate; } catch { }
            }
            return null;
        }

        private static int InstallSilent(string[] args)
        {
            try
            {
                if (IsAppRunning() && !CloseRunningApp())
                {
                    WriteLog(new InvalidOperationException("流光仍在运行，无法继续安装。"));
                    return 1;
                }
                var dir = InstallDirFromArgs(args);
                if (string.IsNullOrWhiteSpace(dir)) dir = InstallerWindow.DetectExistingInstallDir();
                if (string.IsNullOrWhiteSpace(dir))
                {
                    var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                    dir = Path.Combine(local, "Programs", "Flowlight");
                }
                DirectInstall(dir, null);
                if (_forceRun)
                {
                    var exe = Path.Combine(dir, "流光.exe");
                    if (File.Exists(exe)) { try { Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true }); } catch { } }
                }
                return 0;
            }
            catch (Exception ex)
            {
                WriteLog(ex);
                return 1;
            }
        }

        internal static void WriteLog(Exception ex)
        {
            var text = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + ex.ToString() + Environment.NewLine;
            try
            {
                var logDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Flowlight");
                Directory.CreateDirectory(logDir);
                File.AppendAllText(Path.Combine(logDir, "installer.log"), text);
            }
            catch { }
            try { File.AppendAllText(Path.Combine(Path.GetTempPath(), "flowlight-installer.log"), text); } catch { }
        }
    }

    internal sealed class InstallerWindow : Window
    {
        private const double Corner = 40;
        private readonly Brush _bg = Gradient("#F8F9FF", "#E9EDFF");
        private readonly Brush _panel = Gradient("#F0EEFF", "#D9E0FF");
        private readonly Brush _card = Gradient("#FFFFFF", "#F5F7FF");
        private readonly Brush _field = Brush("#FFFFFF");
        private readonly Brush _line = Brush("#D9DEEF");
        private readonly Brush _text = Brush("#171A33");
        private readonly Brush _muted = Brush("#626A8A");
        private readonly Brush _accent = Brush("#5B5BFF");

        private readonly TextBox _pathBox = new TextBox();
        private readonly Border _pathBorder = new Border();
        private readonly Grid _installPage = new Grid();
        private readonly Grid _progressPage = new Grid();
        private readonly Grid _donePage = new Grid();
        private readonly Button _installButton = new Button();
        private readonly TextBlock _status = new TextBlock();
        private readonly CheckBox _launch = new CheckBox();
        private readonly CheckBox _desktopShortcut = new CheckBox();
        private readonly CheckBox _startMenuShortcut = new CheckBox();
        private string _installDir = "";
        private readonly bool _existingInstallDetected;

        public InstallerWindow()
        {
            Title = "安装 流光";
            Width = 960;
            Height = 620;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            FontFamily = new FontFamily("Microsoft YaHei UI");
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
            UseLayoutRounding = true;

            var overrideDir = Environment.GetEnvironmentVariable("FLOWLIGHT_INSTALL_DIR");
            var existing = string.IsNullOrWhiteSpace(overrideDir) ? DetectExistingInstallDir() : null;
            _existingInstallDetected = !string.IsNullOrEmpty(existing);
            _installDir = NormalizeInstallDir(existing ?? DefaultInstallDir());

            var root = new Border
            {
                Margin = new Thickness(22),
                CornerRadius = new CornerRadius(Corner),
                Background = _bg,
                BorderBrush = Brush("#FFFFFF"),
                BorderThickness = new Thickness(1.5),
                ClipToBounds = true
            };
            var layout = new Grid();
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(320) });
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            root.Child = layout;

            var brand = BuildBrandPanel();
            Grid.SetColumn(brand, 0);
            layout.Children.Add(brand);

            var content = new Border { Background = _card, CornerRadius = new CornerRadius(0, Corner, Corner, 0), Padding = new Thickness(42, 34, 38, 30) };
            Grid.SetColumn(content, 1);
            var contentGrid = new Grid();
            content.Child = contentGrid;
            layout.Children.Add(content);

            var close = new Button
            {
                Content = "✕",
                Style = ButtonStyle(false, true),
                Width = 34,
                Height = 32,
                Padding = new Thickness(0),
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Top,
                Margin = new Thickness(0, 0, 22, 0),
                FontSize = 13
            };
            close.Click += (s, e) => Close();
            // 关闭按钮放在内容区右上角（父级 Grid 是内容区）
            Panel.SetZIndex(close, 20);

            BuildInstallPage();
            BuildProgressPage();
            BuildDonePage();
            _installPage.Margin = new Thickness(0, 12, 0, 0);
            _progressPage.Margin = new Thickness(0, 12, 0, 0);
            _donePage.Margin = new Thickness(0, 12, 0, 0);
            _progressPage.Visibility = Visibility.Collapsed;
            _donePage.Visibility = Visibility.Collapsed;
            contentGrid.Children.Add(_installPage);
            contentGrid.Children.Add(_progressPage);
            contentGrid.Children.Add(_donePage);
            contentGrid.Children.Add(close);

            Content = root;
            PreviewKeyDown += (s, e) => { if (e.Key == Key.Escape) Close(); };
        }

        internal static string DetectExistingInstallDir()
        {
            var running = RunningInstallDir();
            if (running != null) return running;
            var existing = DetectFromUninstallRegistry(Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Uninstall");
            if (existing != null) return existing;
            existing = DetectFromUninstallRegistry(Registry.LocalMachine, @"Software\Microsoft\Windows\CurrentVersion\Uninstall");
            if (existing != null) return existing;
            existing = DetectFromUninstallRegistry(Registry.LocalMachine, @"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall");
            if (existing != null) return existing;
            existing = DetectFromShortcuts();
            if (existing != null) return existing;

            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            var candidates = new[]
            {
                Path.Combine(local, "Programs", "Flowlight"),
                Path.Combine(local, "Programs", "流光"),
                Path.Combine(local, "Programs", "Liuguang"),
                Path.Combine(local, "Programs", "shizi"),
                Path.Combine(local, "Flowlight"),
                Path.Combine(local, "流光"),
                Path.Combine(local, "Liuguang"),
                Path.Combine(programFiles, "Flowlight")
            };
            foreach (var candidate in candidates)
            {
                if (LooksLikeInstallDir(candidate))
                {
                    try { return Path.GetFullPath(candidate); } catch { }
                }
            }
            existing = DetectFromLikelyDrives();
            if (existing != null) return existing;
            return null;
        }

        private static string DetectFromShortcuts()
        {
            try
            {
                var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                var programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
                var links = new[]
                {
                    Path.Combine(desktop, "流光.lnk"),
                    Path.Combine(desktop, "Flowlight.lnk"),
                    Path.Combine(desktop, "拾字.lnk"),
                    Path.Combine(programs, "流光.lnk"),
                    Path.Combine(programs, "Flowlight.lnk"),
                    Path.Combine(programs, "拾字.lnk")
                };
                var shellType = Type.GetTypeFromProgID("WScript.Shell");
                if (shellType == null) return null;
                var shell = Activator.CreateInstance(shellType);
                if (shell == null) return null;
                foreach (var link in links)
                {
                    if (!File.Exists(link)) continue;
                    try
                    {
                        var shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { link });
                        if (shortcut == null) continue;
                        var target = Convert.ToString(shortcut.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, shortcut, null));
                        var dir = string.IsNullOrWhiteSpace(target) ? null : Path.GetDirectoryName(target);
                        if (LooksLikeInstallDir(dir)) return Path.GetFullPath(dir);
                    }
                    catch { }
                }
            }
            catch { }
            return null;
        }

        private static string DetectFromLikelyDrives()
        {
            try
            {
                foreach (var drive in DriveInfo.GetDrives())
                {
                    try
                    {
                        if (drive.DriveType != DriveType.Fixed && drive.DriveType != DriveType.Removable) continue;
                        var root = drive.RootDirectory.FullName;
                        var candidates = new[]
                        {
                            Path.Combine(root, "Flowlight"),
                            Path.Combine(root, "流光"),
                            Path.Combine(root, "software", "Flowlight"),
                            Path.Combine(root, "software", "流光"),
                            Path.Combine(root, "Program Files", "Flowlight"),
                            Path.Combine(root, "Program Files (x86)", "Flowlight"),
                            Path.Combine(root, "apps", "Flowlight")
                        };
                        foreach (var candidate in candidates)
                        {
                            if (LooksLikeInstallDir(candidate)) return Path.GetFullPath(candidate);
                        }
                    }
                    catch { }
                }
            }
            catch { }
            return null;
        }

        private static string RunningInstallDir()
        {
            var names = new[] { "流光", "Flowlight", "Shizi", "拾字", "liuguang" };
            foreach (var name in names)
            {
                try
                {
                    foreach (var process in Process.GetProcessesByName(name))
                    {
                        try
                        {
                            var file = process.MainModule == null ? null : process.MainModule.FileName;
                            var dir = string.IsNullOrWhiteSpace(file) ? null : Path.GetDirectoryName(file);
                            if (LooksLikeInstallDir(dir)) return Path.GetFullPath(dir);
                        }
                        catch { }
                        finally { process.Dispose(); }
                    }
                }
                catch { }
            }
            return null;
        }

        private static string DetectFromUninstallRegistry(RegistryKey hive, string path)
        {
            try
            {
                using (var root = hive.OpenSubKey(path))
                {
                    if (root == null) return null;
                    foreach (var name in root.GetSubKeyNames())
                    {
                        string displayName = "";
                        string displayIcon = "";
                        string uninstallString = "";
                        string installLocation = "";
                        try
                        {
                            using (var item = root.OpenSubKey(name))
                            {
                                if (item == null) continue;
                                displayName = Convert.ToString(item.GetValue("DisplayName")) ?? "";
                                displayIcon = Convert.ToString(item.GetValue("DisplayIcon")) ?? "";
                                uninstallString = Convert.ToString(item.GetValue("UninstallString")) ?? "";
                                installLocation = Convert.ToString(item.GetValue("InstallLocation")) ?? "";
                            }
                        }
                        catch { continue; }
                        if (!IsFlowlightName(displayName) && !IsFlowlightPath(displayIcon) &&
                            !IsFlowlightPath(uninstallString) && !IsFlowlightPath(installLocation)) continue;
                        string candidate = null;
                        if (!string.IsNullOrWhiteSpace(installLocation)) candidate = installLocation.Trim().Trim('"');
                        if (!LooksLikeInstallDir(candidate)) candidate = DirectoryFromExecutablePath(displayIcon);
                        if (!LooksLikeInstallDir(candidate)) candidate = DirectoryFromCommand(uninstallString);
                        if (LooksLikeInstallDir(candidate)) return Path.GetFullPath(candidate);
                    }
                }
            }
            catch { }
            return null;
        }

        private static bool IsFlowlightName(string value)
        {
            if (string.IsNullOrWhiteSpace(value)) return false;
            var text = value.ToLowerInvariant();
            return text.Contains("流光") || text.Contains("flowlight") || text.Contains("liuguang") ||
                   text.Contains("拾字") || text.Contains("shizi");
        }

        private static bool IsFlowlightPath(string value)
        {
            return IsFlowlightName(value);
        }

        private static string DirectoryFromExecutablePath(string value)
        {
            if (string.IsNullOrWhiteSpace(value)) return null;
            var text = value.Trim();
            if (text.StartsWith("\""))
            {
                var end = text.IndexOf('"', 1);
                if (end <= 1) return null;
                text = text.Substring(1, end - 1);
            }
            else
            {
                var comma = text.IndexOf(',');
                if (comma > 0) text = text.Substring(0, comma).Trim();
            }
            try
            {
                if (File.Exists(text)) return Path.GetDirectoryName(text);
            }
            catch { }
            return null;
        }

        private static string DirectoryFromCommand(string command)
        {
            if (string.IsNullOrWhiteSpace(command)) return null;
            var text = command.Trim();
            string exe;
            if (text.StartsWith("\""))
            {
                var end = text.IndexOf('"', 1);
                if (end <= 1) return null;
                exe = text.Substring(1, end - 1);
            }
            else
            {
                var space = text.IndexOf(' ');
                exe = space > 0 ? text.Substring(0, space) : text;
            }
            try
            {
                if (File.Exists(exe)) return Path.GetDirectoryName(exe);
            }
            catch { }
            return null;
        }

        private static bool LooksLikeInstallDir(string dir)
        {
            if (string.IsNullOrWhiteSpace(dir)) return false;
            try
            {
                if (!Directory.Exists(dir)) return false;
                var names = new[] { "流光.exe", "Flowlight.exe", "Shizi.exe", "拾字.exe", "liuguang.exe" };
                foreach (var name in names)
                {
                    if (File.Exists(Path.Combine(dir, name))) return true;
                }
            }
            catch { }
            return false;
        }

        internal static bool IsAppRunning()
        {
            var names = new[] { "流光", "Flowlight", "Shizi", "拾字", "liuguang" };
            foreach (var name in names)
            {
                try
                {
                    var processes = Process.GetProcessesByName(name);
                    foreach (var process in processes)
                    {
                        try
                        {
                            if (!process.HasExited) return true;
                        }
                        finally
                        {
                            process.Dispose();
                        }
                    }
                }
                catch
                {
                    // 枚举某个进程名失败时继续检查其他名称。
                }
            }
            return false;
        }

        internal static bool CloseRunningApp()
        {
            var names = new[] { "流光", "Flowlight", "Shizi", "拾字", "liuguang" };
            foreach (var name in names)
            {
                try
                {
                    foreach (var process in Process.GetProcessesByName(name))
                    {
                        try
                        {
                            if (process.HasExited) continue;
                            // 先礼貌地请求关闭主窗口；托盘驻留不退出时再强制结束。
                            process.CloseMainWindow();
                            if (!process.WaitForExit(1200))
                            {
                                process.Kill();
                                process.WaitForExit(3000);
                            }
                        }
                        catch
                        {
                            // 单个进程关闭失败时继续尝试其他进程，最后通过 IsAppRunning 统一确认。
                        }
                        finally
                        {
                            process.Dispose();
                        }
                    }
                }
                catch
                {
                    // 枚举失败时继续处理其他进程名。
                }
            }
            try { System.Threading.Thread.Sleep(500); } catch { }
            return !IsAppRunning();
        }

        private static string DefaultInstallDir()
        {
            var overrideDir = Environment.GetEnvironmentVariable("FLOWLIGHT_INSTALL_DIR");
            if (!string.IsNullOrWhiteSpace(overrideDir)) return overrideDir;
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            // 安装目录使用英文品牌名，避免中文路径在命令行/脚本/旧系统组件里出问题。
            // 旧版本装在“流光”、Liuguang 或 shizi 目录时，升级后由应用的数据迁移逻辑搬到新目录。
            return Path.Combine(local, "Programs", "Flowlight");
        }

        private Border BuildBrandPanel()
        {
            var panel = new Border { Background = _panel, CornerRadius = new CornerRadius(Corner, 0, 0, Corner), BorderBrush = Brush("#D9DEFF"), BorderThickness = new Thickness(0, 0, 1, 0) };
            panel.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) { try { DragMove(); } catch { } } };
            var grid = new Grid();
            panel.Child = grid;

            var dots = new Canvas { IsHitTestVisible = false, ClipToBounds = true };
            double[,] specs = { { 40.0, 78.0, 5.0, 0.24 }, { 250.0, 120.0, 8.0, 0.18 }, { 205.0, 392.0, 6.0, 0.2 }, { 72.0, 450.0, 4.0, 0.28 }, { 264.0, 300.0, 3.0, 0.3 }, { 132.0, 58.0, 3.0, 0.35 } };
            for (int i = 0; i < specs.GetLength(0); i++)
            {
                var dot = new System.Windows.Shapes.Ellipse
                {
                    Width = specs[i, 2],
                    Height = specs[i, 2],
                    Fill = Brush("#5B5BFF"),
                    Opacity = specs[i, 3]
                };
                Canvas.SetLeft(dot, specs[i, 0]);
                Canvas.SetTop(dot, specs[i, 1]);
                dots.Children.Add(dot);
            }
            grid.Children.Add(dots);

            var stack = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(38, 0, 30, 30) };
            var icon = new Image
            {
                Source = LoadBitmap("app-icon.png"),
                Width = 104,
                Height = 104,
                HorizontalAlignment = HorizontalAlignment.Left,
                Effect = new DropShadowEffect { BlurRadius = 30, ShadowDepth = 8, Opacity = 0.35, Color = Colors.Black }
            };
            RenderOptions.SetBitmapScalingMode(icon, BitmapScalingMode.HighQuality);
            stack.Children.Add(icon);
            stack.Children.Add(new TextBlock
            {
                Text = "流光",
                Foreground = _text,
                FontSize = 42,
                FontWeight = FontWeights.Bold,
                Margin = new Thickness(0, 24, 0, 0)
            });
            stack.Children.Add(new TextBlock
            {
                Text = "FLOWLIGHT",
                Foreground = Brush("#5B5BFF"),
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Margin = new Thickness(3, 2, 0, 0)
            });
            stack.Children.Add(new TextBlock
            {
                Text = "网页、字幕与笔记的\n随身工作台",
                Foreground = Brush("#3F456B"),
                FontSize = 16,
                LineHeight = 27,
                Margin = new Thickness(0, 26, 0, 0)
            });
            grid.Children.Add(stack);

            grid.Children.Add(new TextBlock
            {
                Text = "FLOWLIGHT  ·  DESKTOP 0.240.2",
                Foreground = Brush("#7A82AA"),
                FontSize = 10,
                VerticalAlignment = VerticalAlignment.Bottom,
                Margin = new Thickness(40, 0, 0, 30)
            });
            return panel;
        }

        private void BuildInstallPage()
        {
            var stack = new StackPanel();
            stack.Children.Add(new TextBlock { Text = "安装 流光", Foreground = _text, FontSize = 30, FontWeight = FontWeights.Bold });
            stack.Children.Add(new TextBlock { Text = _existingInstallDetected ? "已检测到原来的安装位置，默认覆盖升级；也可以改成其他目录。" : "选择安装位置，开始使用新的随身工作台。", Foreground = _muted, FontSize = 15, Margin = new Thickness(0, 10, 0, 0) });

            stack.Children.Add(new TextBlock { Text = "安装位置", Foreground = _text, FontSize = 14, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 34, 0, 8) });

            var row = new Grid();
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _pathBorder.Background = _field;
            _pathBorder.BorderBrush = _line;
            _pathBorder.BorderThickness = new Thickness(1);
            _pathBorder.CornerRadius = new CornerRadius(14);
            _pathBorder.Padding = new Thickness(14, 0, 14, 0);
            _pathBorder.Height = 46;

            _pathBox.Text = _installDir;
            _pathBox.Background = Brushes.Transparent;
            _pathBox.Foreground = _text;
            _pathBox.BorderThickness = new Thickness(0);
            _pathBox.FontSize = 13;
            _pathBox.VerticalContentAlignment = VerticalAlignment.Center;
            _pathBox.CaretBrush = _text;
            _pathBox.SelectionBrush = Brush("#5B5BFF");
            _pathBox.GotKeyboardFocus += (s, e) => { _pathBorder.BorderBrush = _accent; };
            _pathBox.LostKeyboardFocus += (s, e) => { _pathBorder.BorderBrush = _line; };
            _pathBorder.Child = _pathBox;
            row.Children.Add(_pathBorder);

            var browse = new Button
            {
                Content = "选择文件夹",
                Style = ButtonStyle(false, false),
                Height = 46,
                MinWidth = 108,
                Margin = new Thickness(10, 0, 0, 0),
                Padding = new Thickness(18, 0, 18, 0)
            };
            browse.Click += (s, e) => BrowseFolder();
            Grid.SetColumn(browse, 1);
            row.Children.Add(browse);

            var resetDir = new Button
            {
                Content = "恢复默认位置",
                Style = ButtonStyle(false, false),
                Height = 46,
                MinWidth = 112,
                Margin = new Thickness(10, 0, 0, 0),
                Padding = new Thickness(16, 0, 16, 0)
            };
            resetDir.Click += (s, e) => RestoreDefaultInstallDir();
            Grid.SetColumn(resetDir, 2);
            row.Children.Add(resetDir);
            stack.Children.Add(row);

            stack.Children.Add(new TextBlock
            {
                Text = "数据默认保存在安装目录的 data 文件夹。\n卸载时可以选择保留个人数据；不会改动已有设置。",
                Foreground = _muted,
                FontSize = 13,
                LineHeight = 21,
                Margin = new Thickness(0, 16, 0, 0)
            });

            var footer = new Grid { Margin = new Thickness(0, 40, 0, 0) };
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var version = Assembly.GetExecutingAssembly().GetName().Version;
            var versionText = version == null ? "" : string.Format("{0}.{1}.{2}", version.Major, version.Minor, version.Build);
            var hint = new TextBlock { Text = "流光 " + versionText, Foreground = Brush("#7A82AA"), FontSize = 12, VerticalAlignment = VerticalAlignment.Center };
            footer.Children.Add(hint);

            var actions = new StackPanel { Orientation = Orientation.Horizontal };
            var cancel = new Button { Content = "取消", Style = ButtonStyle(false, false), Height = 44, MinWidth = 92, Padding = new Thickness(22, 0, 22, 0), Margin = new Thickness(0, 0, 10, 0) };
            cancel.Click += (s, e) => Close();
            _installButton.Content = "安装";
            _installButton.Style = ButtonStyle(true, false);
            _installButton.Height = 44;
            _installButton.MinWidth = 112;
            _installButton.Padding = new Thickness(30, 0, 30, 0);
            _installButton.Click += async (s, e) => await StartInstallAsync();
            actions.Children.Add(cancel);
            actions.Children.Add(_installButton);
            Grid.SetColumn(actions, 1);
            footer.Children.Add(actions);
            stack.Children.Add(footer);

            _installPage.Children.Add(stack);
        }

        private void BuildProgressPage()
        {
            var stack = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            stack.Children.Add(new TextBlock { Text = "正在安装流光", Foreground = _text, FontSize = 30, FontWeight = FontWeights.Bold });
            stack.Children.Add(new TextBlock { Text = "正在准备文件，请稍候…", Foreground = _muted, FontSize = 14, Margin = new Thickness(0, 12, 0, 0) });
            var progress = new ProgressBar
            {
                IsIndeterminate = true,
                Height = 8,
                Margin = new Thickness(0, 34, 0, 0),
                Foreground = _accent,
                Background = Brush("#E6E9F8"),
                BorderThickness = new Thickness(0)
            };
            stack.Children.Add(progress);
            _status.Text = "正在安装流光，请勿关闭窗口。";
            _status.Foreground = _muted;
            _status.FontSize = 12;
            _status.Margin = new Thickness(0, 14, 0, 0);
            stack.Children.Add(_status);
            _progressPage.Children.Add(stack);
        }

        private void BuildDonePage()
        {
            var stack = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            var badge = new Border
            {
                Width = 58,
                Height = 58,
                CornerRadius = new CornerRadius(18),
                Background = Brush("#E7EAFF"),
                HorizontalAlignment = HorizontalAlignment.Left,
                Child = new TextBlock { Text = "✓", Foreground = _accent, FontSize = 30, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center }
            };
            stack.Children.Add(badge);
            stack.Children.Add(new TextBlock { Text = "安装完成", Foreground = _text, FontSize = 30, FontWeight = FontWeights.Bold, Margin = new Thickness(0, 22, 0, 0) });
            stack.Children.Add(new TextBlock { Text = "按需选择附加选项，然后点击「完成」。", Foreground = _muted, FontSize = 14, Margin = new Thickness(0, 10, 0, 0) });
            ConfigureCheckBox(_desktopShortcut, "创建桌面快捷方式", true, 24);
            ConfigureCheckBox(_startMenuShortcut, "创建开始菜单快捷方式", true, 10);
            ConfigureCheckBox(_launch, "启动 流光", true, 10);
            stack.Children.Add(_desktopShortcut);
            stack.Children.Add(_startMenuShortcut);
            stack.Children.Add(_launch);

            var footer = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 30, 0, 0) };
            var done = new Button
            {
                Content = "完成",
                Style = ButtonStyle(true, false),
                Height = 44,
                Width = 150
            };
            done.Click += (s, e) => ApplyPostInstallOptions();
            footer.Children.Add(done);
            var openFolder = new Button
            {
                Content = "打开安装目录",
                Style = ButtonStyle(false, false),
                Height = 44,
                MinWidth = 128,
                Margin = new Thickness(10, 0, 0, 0)
            };
            openFolder.Click += (s, e) =>
            {
                try { Process.Start(new ProcessStartInfo("explorer.exe", "\"" + _installDir + "\"") { UseShellExecute = true }); } catch { }
            };
            footer.Children.Add(openFolder);
            stack.Children.Add(footer);
            _donePage.Children.Add(stack);
        }

        private void BrowseFolder()
        {
            using (var dialog = new System.Windows.Forms.FolderBrowserDialog
            {
                Description = "选择流光的安装位置",
                SelectedPath = Directory.Exists(_pathBox.Text) ? _pathBox.Text : _installDir,
                ShowNewFolderButton = true
            })
            {
                if (dialog.ShowDialog() == System.Windows.Forms.DialogResult.OK)
                {
                    _pathBox.Text = NormalizeInstallDir(dialog.SelectedPath);
                }
            }
        }

        private void RestoreDefaultInstallDir()
        {
            _pathBox.Text = NormalizeInstallDir(DefaultInstallDir());
            _pathBox.Focus();
            _pathBox.CaretIndex = _pathBox.Text.Length;
        }

        private async Task StartInstallAsync()
        {
            var dir = (_pathBox.Text ?? "").Trim().Trim('"');
            if (string.IsNullOrWhiteSpace(dir))
            {
                MessageBox.Show(this, "请选择安装位置。", "流光安装", MessageBoxButton.OK, MessageBoxImage.Information);
                return;
            }
            try
            {
                dir = NormalizeInstallDir(dir);
                _pathBox.Text = dir;
            }
            catch
            {
                MessageBox.Show(this, "安装位置无效，请重新选择。", "流光安装", MessageBoxButton.OK, MessageBoxImage.Warning);
                return;
            }
            _installDir = dir;
            _installPage.Visibility = Visibility.Collapsed;
            _progressPage.Visibility = Visibility.Visible;
            _installButton.IsEnabled = false;

            if (Program.IsAppRunning())
            {
                _status.Text = "正在关闭正在运行的流光…";
                var closed = await Task.Run(() => Program.CloseRunningApp());
                if (!closed)
                {
                    _progressPage.Visibility = Visibility.Collapsed;
                    _installPage.Visibility = Visibility.Visible;
                    _installButton.IsEnabled = true;
                    MessageBox.Show(this, "没能自动关闭正在运行的流光。请先在任务管理器中结束流光进程（包括托盘图标），或以管理员身份运行安装器后再试。", "流光安装", MessageBoxButton.OK, MessageBoxImage.Warning);
                    return;
                }
            }

            try
            {
                await Task.Run(() => Program.DirectInstall(dir, message =>
                {
                    Dispatcher.Invoke(new Action(() => { _status.Text = message; }));
                }));
                _progressPage.Visibility = Visibility.Collapsed;
                _donePage.Visibility = Visibility.Visible;
            }
            catch (Exception ex)
            {
                _progressPage.Visibility = Visibility.Collapsed;
                _installPage.Visibility = Visibility.Visible;
                Program.WriteLog(ex);
                MessageBox.Show(this, "安装没有完成：" + ex.Message, "流光安装", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }

        private static Style CheckBoxStyle()
        {
            var style = new Style(typeof(CheckBox));
            var panel = new FrameworkElementFactory(typeof(StackPanel));
            panel.SetValue(StackPanel.OrientationProperty, Orientation.Horizontal);
            var box = new FrameworkElementFactory(typeof(Border));
            box.Name = "box";
            box.SetValue(FrameworkElement.WidthProperty, 18.0);
            box.SetValue(FrameworkElement.HeightProperty, 18.0);
            box.SetValue(Border.CornerRadiusProperty, new CornerRadius(6));
            box.SetValue(Border.BackgroundProperty, Brush("#FFFFFF"));
            box.SetValue(Border.BorderBrushProperty, Brush("#CDD4EC"));
            box.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            box.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            box.SetValue(FrameworkElement.MarginProperty, new Thickness(0, 0, 10, 0));
            var tick = new FrameworkElementFactory(typeof(TextBlock));
            tick.Name = "tick";
            tick.SetValue(TextBlock.TextProperty, "✓");
            tick.SetValue(TextBlock.ForegroundProperty, Brushes.White);
            tick.SetValue(TextBlock.FontSizeProperty, 12.0);
            tick.SetValue(TextBlock.FontWeightProperty, FontWeights.Bold);
            tick.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            tick.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            tick.SetValue(UIElement.VisibilityProperty, Visibility.Collapsed);
            box.AppendChild(tick);
            var content = new FrameworkElementFactory(typeof(ContentPresenter));
            content.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            panel.AppendChild(box);
            panel.AppendChild(content);
            var template = new ControlTemplate(typeof(CheckBox)) { VisualTree = panel };
            var checkedTrigger = new Trigger { Property = CheckBox.IsCheckedProperty, Value = true };
            checkedTrigger.Setters.Add(new Setter(Border.BackgroundProperty, Brush("#5B5BFF")) { TargetName = "box" });
            checkedTrigger.Setters.Add(new Setter(Border.BorderBrushProperty, Brush("#5B5BFF")) { TargetName = "box" });
            checkedTrigger.Setters.Add(new Setter(UIElement.VisibilityProperty, Visibility.Visible) { TargetName = "tick" });
            template.Triggers.Add(checkedTrigger);
            var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(Border.BorderBrushProperty, Brush("#7B78FF")) { TargetName = "box" });
            template.Triggers.Add(hover);
            style.Setters.Add(new Setter(Control.TemplateProperty, template));
            style.Setters.Add(new Setter(Control.ForegroundProperty, Brush("#242847")));
            style.Setters.Add(new Setter(Control.FontSizeProperty, 13.0));
            style.Setters.Add(new Setter(Control.CursorProperty, Cursors.Hand));
            return style;
        }

        private static string NormalizeInstallDir(string dir)
        {
            dir = (dir ?? "").Trim().Trim('"');
            if (dir.Length == 0) return dir;
            string full;
            try { full = Path.GetFullPath(dir); } catch { return dir; }
            // 已经检测到/选择了真实的安装目录（里面有程序文件）时原样保留，
            // 不再机械追加 Flowlight，避免覆盖升级跑到新目录。
            if (LooksLikeInstallDir(full)) return full;
            var root = Path.GetPathRoot(full) ?? "";
            if (string.Equals(full, root, StringComparison.OrdinalIgnoreCase))
            {
                return Path.Combine(root, "Flowlight");
            }
            full = full.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            if (string.Equals(Path.GetFileName(full), "Flowlight", StringComparison.OrdinalIgnoreCase))
            {
                return full;
            }
            return Path.Combine(full, "Flowlight");
        }

        private void ConfigureCheckBox(CheckBox box, string text, bool isChecked, double marginTop)
        {
            box.Style = CheckBoxStyle();
            box.Content = text;
            box.IsChecked = isChecked;
            box.Foreground = _text;
            box.FontSize = 13;
            box.Margin = new Thickness(0, marginTop, 0, 0);
            box.VerticalContentAlignment = VerticalAlignment.Center;
            box.Cursor = Cursors.Hand;
        }

        private void ApplyPostInstallOptions()
        {
            try
            {
                var exe = Path.Combine(_installDir, "流光.exe");
                var desktop = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "流光.lnk");
                var startMenu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "流光.lnk");
                if (_desktopShortcut.IsChecked == true) EnsureShortcut(desktop, exe); else TryDelete(desktop);
                if (_startMenuShortcut.IsChecked == true) EnsureShortcut(startMenu, exe); else TryDelete(startMenu);
                if (_launch.IsChecked == true && File.Exists(exe))
                {
                    Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true });
                }
            }
            catch
            {
                // 快捷方式创建失败不阻塞退出；应用本体已安装完成。
            }
            Close();
        }

        private static void EnsureShortcut(string linkPath, string targetPath)
        {
            if (!File.Exists(targetPath)) return;
            var parent = Path.GetDirectoryName(linkPath);
            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            var shell = Activator.CreateInstance(shellType);
            if (shell == null) return;
            var shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { linkPath });
            if (shortcut == null) return;
            var type = shortcut.GetType();
            type.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
            type.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { Path.GetDirectoryName(targetPath) });
            type.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "流光 — 网页、字幕与笔记的随身工作台" });
            type.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath + ",0" });
            type.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
        }

        private static void TryDelete(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        private static Brush Brush(string hex)
        {
            var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
            brush.Freeze();
            return brush;
        }

        private static Brush Gradient(string from, string to)
        {
            var brush = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 1)
            };
            brush.GradientStops.Add(new GradientStop((Color)ColorConverter.ConvertFromString(from), 0));
            brush.GradientStops.Add(new GradientStop((Color)ColorConverter.ConvertFromString(to), 1));
            brush.Freeze();
            return brush;
        }

        private static BitmapImage LoadBitmap(string name)
        {
            var asm = Assembly.GetExecutingAssembly();
            var resource = asm.GetManifestResourceNames().FirstOrDefault(n => n.EndsWith(name, StringComparison.OrdinalIgnoreCase));
            if (resource == null) return null;
            using (var stream = asm.GetManifestResourceStream(resource))
            {
                var image = new BitmapImage();
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                image.StreamSource = stream;
                image.EndInit();
                image.Freeze();
                return image;
            }
        }

        private static Style ButtonStyle(bool primary, bool icon)
        {
            var style = new Style(typeof(Button));
            style.Setters.Add(new Setter(Control.TemplateProperty, ButtonTemplate()));
            style.Setters.Add(new Setter(Control.CursorProperty, Cursors.Hand));
            style.Setters.Add(new Setter(Control.FontFamilyProperty, new FontFamily("Microsoft YaHei UI")));
            style.Setters.Add(new Setter(Control.FontSizeProperty, 14.0));
            style.Setters.Add(new Setter(Control.FontWeightProperty, FontWeights.SemiBold));
            if (primary)
            {
                style.Setters.Add(new Setter(Control.BackgroundProperty, Gradient("#7B78FF", "#4F5BFF")));
                style.Setters.Add(new Setter(Control.ForegroundProperty, Brushes.White));
                style.Setters.Add(new Setter(Control.BorderBrushProperty, Brush("#6C68FF")));
            }
            else
            {
                style.Setters.Add(new Setter(Control.BackgroundProperty, Brush("#FFFFFF")));
                style.Setters.Add(new Setter(Control.ForegroundProperty, Brush("#242847")));
                style.Setters.Add(new Setter(Control.BorderBrushProperty, Brush("#D9DEEF")));
            }
            var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(Control.BackgroundProperty, primary ? Gradient("#8C89FF", "#5C68FF") : Brush("#F0F2FF")));
            hover.Setters.Add(new Setter(Control.BorderBrushProperty, primary ? Brush("#7C84FF") : Brush("#BFC8EA")));
            style.Triggers.Add(hover);
            var pressed = new Trigger { Property = Button.IsPressedProperty, Value = true };
            pressed.Setters.Add(new Setter(Control.BackgroundProperty, primary ? Gradient("#6B68FF", "#3F4BE6") : Brush("#E6EAFF")));
            style.Triggers.Add(pressed);
            var disabled = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
            disabled.Setters.Add(new Setter(Control.OpacityProperty, 0.45));
            style.Triggers.Add(disabled);
            return style;
        }

        private static ControlTemplate ButtonTemplate()
        {
            var border = new FrameworkElementFactory(typeof(Border));
            border.Name = "b";
            border.SetValue(Border.CornerRadiusProperty, new CornerRadius(14));
            border.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            border.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            border.SetBinding(Border.BorderBrushProperty, new System.Windows.Data.Binding("BorderBrush") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
            presenter.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            presenter.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            border.SetBinding(Border.PaddingProperty, new System.Windows.Data.Binding("Padding") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            border.AppendChild(presenter);
            var template = new ControlTemplate(typeof(Button)) { VisualTree = border };
            return template;
        }
    }
}
