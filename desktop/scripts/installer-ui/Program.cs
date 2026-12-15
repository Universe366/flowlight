using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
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
        private static bool _updatedMode;
        private static bool _forceRun;

        [STAThread]
        public static int Main(string[] args)
        {
            // 自动更新会以 --updated / --force-run 调用安装器；
            // 界面安装完成后需要把这两个参数继续传给内层 NSIS 安装包。
            _updatedMode = args.Any(a => string.Equals(a, "--updated", StringComparison.OrdinalIgnoreCase));
            _forceRun = args.Any(a => string.Equals(a, "--force-run", StringComparison.OrdinalIgnoreCase));
            if (args.Any(a => string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase)))
            {
                return SilentInstall(args);
            }

            var app = new System.Windows.Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            var window = new InstallerWindow();
            app.Run(window);
            return 0;
        }

        internal static string ExtractInnerInstaller()
        {
            var asm = Assembly.GetExecutingAssembly();
            var name = asm.GetManifestResourceNames()
                .FirstOrDefault(n => n.EndsWith("flowlight-nsis.exe", StringComparison.OrdinalIgnoreCase));
            if (name == null) throw new InvalidOperationException("安装器资源缺失");
            string exeDir = null;
            try { exeDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location); } catch { }
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            // 某些安全策略会阻止从 %TEMP% 直接运行可执行文件（表现为“访问被拒绝”），
            // 优先释放到当前用户自己的 AppData，其次安装器所在目录，最后才回退系统临时目录。
            var dirs = new[]
            {
                string.IsNullOrEmpty(local) ? null : Path.Combine(local, "Flowlight", "installer-temp"),
                exeDir,
                Path.GetTempPath()
            };
            Exception lastError = null;
            foreach (var dir in dirs)
            {
                if (string.IsNullOrWhiteSpace(dir)) continue;
                try
                {
                    Directory.CreateDirectory(dir);
                    var temp = Path.Combine(dir, "flowlight-setup-" + Guid.NewGuid().ToString("N") + ".exe");
                    using (var input = asm.GetManifestResourceStream(name))
                    using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    {
                        if (input == null) throw new InvalidOperationException("安装器资源无法读取");
                        input.CopyTo(output);
                    }
                    return temp;
                }
                catch (Exception ex)
                {
                    lastError = ex;
                }
            }
            throw new InvalidOperationException("无法释放安装组件：" + (lastError == null ? "未知错误" : lastError.Message));
        }

        internal static string UpdateForwardArgs()
        {
            return (_updatedMode ? " --updated" : "") + (_forceRun ? " --force-run" : "");
        }

        internal static int RunInnerInstaller(string inner, string arguments)
        {
            var psi = new ProcessStartInfo
            {
                FileName = inner,
                Arguments = arguments,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            };
            try
            {
                using (var process = Process.Start(psi))
                {
                    if (process == null) return 1;
                    process.WaitForExit();
                    return process.ExitCode;
                }
            }
            catch (Exception first)
            {
                // 直接 CreateProcess 被安全软件拦截时，尝试通过 ShellExecute 启动。
                var shellPsi = new ProcessStartInfo
                {
                    FileName = inner,
                    Arguments = arguments,
                    UseShellExecute = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                try
                {
                    using (var process = Process.Start(shellPsi))
                    {
                        if (process == null) return 1;
                        process.WaitForExit();
                        return process.ExitCode;
                    }
                }
                catch
                {
                    throw new InvalidOperationException("无法启动安装组件：" + first.Message);
                }
            }
        }

        private static int SilentInstall(string[] args)
        {
            string inner = null;
            try
            {
                inner = ExtractInnerInstaller();
                var forwarded = string.Join(" ", args.Where(a => !string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase)));
                var code = RunInnerInstaller(inner, "/S " + forwarded);
                return code;
            }
            catch
            {
                return 1;
            }
            finally
            {
                if (inner != null)
                {
                    try { File.Delete(inner); } catch { }
                }
            }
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

        private static string DetectExistingInstallDir()
        {
            var existing = DetectFromUninstallRegistry(Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Uninstall");
            if (existing != null) return existing;
            existing = DetectFromUninstallRegistry(Registry.LocalMachine, @"Software\Microsoft\Windows\CurrentVersion\Uninstall");
            if (existing != null) return existing;
            existing = DetectFromUninstallRegistry(Registry.LocalMachine, @"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall");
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
            if (IsAppRunning())
            {
                var choice = MessageBox.Show(
                    this,
                    "检测到流光仍在运行。\n\n选择“是”：自动关闭正在运行的流光并继续安装。\n选择“否”：取消安装，稍后手动退出后再试。",
                    "流光安装",
                    MessageBoxButton.YesNo,
                    MessageBoxImage.Question,
                    MessageBoxResult.Yes);
                if (choice != MessageBoxResult.Yes) return;
                if (!CloseRunningApp())
                {
                    MessageBox.Show(
                        this,
                        "没能自动关闭流光，请先在任务管理器中结束流光进程（包括托盘图标）后再点击安装。",
                        "流光安装",
                        MessageBoxButton.OK,
                        MessageBoxImage.Warning);
                    return;
                }
            }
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

            string inner = null;
            try
            {
                inner = await Task.Run(() => Program.ExtractInnerInstaller());
                var code = await Task.Run(() => Program.RunInnerInstaller(inner, "/S" + Program.UpdateForwardArgs() + " /D=" + dir));
                if (code != 0)
                {
                    throw new InvalidOperationException("安装程序返回错误码 " + code);
                }
                _progressPage.Visibility = Visibility.Collapsed;
                _donePage.Visibility = Visibility.Visible;
            }
            catch (Exception ex)
            {
                _progressPage.Visibility = Visibility.Collapsed;
                _installPage.Visibility = Visibility.Visible;
                try
                {
                    var logDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Flowlight");
                    Directory.CreateDirectory(logDir);
                    File.AppendAllText(Path.Combine(logDir, "installer.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + ex.ToString() + Environment.NewLine);
                }
                catch { }
                MessageBox.Show(this, "安装没有完成：" + ex.Message, "流光安装", MessageBoxButton.OK, MessageBoxImage.Error);
            }
            finally
            {
                if (inner != null)
                {
                    try { File.Delete(inner); } catch { }
                }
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
