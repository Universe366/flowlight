using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows;
using Microsoft.Win32;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace FlowlightUninstallerUi
{
    internal static class Program
    {
        internal const string InstallRegistryKey = @"Software\f389ffb1-8dd6-5680-bb62-d966fd8aaa4e";
        internal const string UninstallRegistryKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\f389ffb1-8dd6-5680-bb62-d966fd8aaa4e";

        [STAThread]
        public static int Main(string[] args)
        {
            var installDir = InstallDirFromArgs(args) ?? AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            if (args.Any(a => string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase)))
            {
                try
                {
                    Uninstall(installDir, IsKeepData(args));
                    return 0;
                }
                catch { return 1; }
            }

            var app = new System.Windows.Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            app.Run(new UninstallerWindow(installDir));
            return 0;
        }

        internal static string InstallDirFromArgs(string[] args)
        {
            foreach (var arg in args)
            {
                if (arg.StartsWith("_?=", StringComparison.OrdinalIgnoreCase))
                {
                    return arg.Substring(3).Trim().Trim('"').TrimEnd('\\');
                }
            }
            return null;
        }

        private static bool IsKeepData(string[] args)
        {
            foreach (var arg in args)
            {
                if (string.Equals(arg, "--keep-data", StringComparison.OrdinalIgnoreCase)) return true;
                if (string.Equals(arg, "/KEEP_APP_DATA", StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        internal static void Uninstall(string installDir, bool keepData)
        {
            if (string.IsNullOrWhiteSpace(installDir)) throw new InvalidOperationException("安装目录为空");
            installDir = Path.GetFullPath(installDir).TrimEnd('\\');
            var root = Path.GetPathRoot(installDir);
            if (string.IsNullOrEmpty(root) || string.Equals(installDir.TrimEnd('\\'), root.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("拒绝删除磁盘根目录");

            if (keepData) PreserveData(installDir);
            DeleteShortcuts();
            DeleteRegistry();
            if (!keepData) DeleteUserData(installDir);
            DeleteDirectoryContents(installDir);
            ScheduleRemoveDirectory(installDir);
        }

        private static void PreserveData(string installDir)
        {
            var source = Path.Combine(installDir, "data");
            if (!Directory.Exists(source)) return;
            var target = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Flowlight", "data");
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                if (Directory.Exists(target)) Directory.Delete(target, true);
                Directory.Move(source, target);
            }
            catch
            {
                try
                {
                    CopyDirectory(source, target);
                    Directory.Delete(source, true);
                }
                catch (Exception ex)
                {
                    throw new InvalidOperationException("无法保留个人数据，已取消卸载：" + ex.Message);
                }
            }
        }

        private static void DeleteShortcuts()
        {
            var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            var programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            foreach (var name in new[] { "流光.lnk", "拾字.lnk", "Flowlight.lnk" })
            {
                try { if (File.Exists(Path.Combine(desktop, name))) File.Delete(Path.Combine(desktop, name)); } catch { }
                try { if (File.Exists(Path.Combine(programs, name))) File.Delete(Path.Combine(programs, name)); } catch { }
            }
        }

        private static void DeleteRegistry()
        {
            var keys = new[]
            {
                InstallRegistryKey,
                UninstallRegistryKey,
                @"Software\Classes\ShiziHTML",
                @"Software\Clients\StartMenuInternet\Shizi",
                @"Software\Classes\Shizi"
            };
            foreach (var path in keys)
            {
                try
                {
                    using (var hive = RegistryKey.OpenBaseKey(RegistryHive.CurrentUser, RegistryView.Registry64))
                    {
                        hive.DeleteSubKeyTree(path, false);
                    }
                }
                catch (Exception ex)
                {
                    // 某些旧版本/系统策略下注册表项可能无权删除，继续清理其他项。
                    System.Diagnostics.Debug.WriteLine("uninstall registry: " + path + " :: " + ex.Message);
                }
                try
                {
                    // .NET 删除失败或被安全软件拦截时，再用系统 reg.exe 兜底（无条件执行一次）。
                    var regExe = Path.Combine(Environment.SystemDirectory, "reg.exe");
                    using (var process = Process.Start(new ProcessStartInfo
                    {
                        FileName = regExe,
                        Arguments = "delete \"HKCU\\" + path + "\" /f /reg:64",
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WindowStyle = ProcessWindowStyle.Hidden
                    }))
                    {
                        if (process != null)
                        {
                            process.WaitForExit(5000);
                        }
                    }
                }
                catch { }
            }
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\RegisteredApplications", true))
                {
                    if (key != null) key.DeleteValue("Shizi", false);
                }
            }
            catch { }
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
                {
                    if (key != null)
                    {
                        foreach (var name in new[] { "流光", "拾字", "shizi", "Shizi" }) key.DeleteValue(name, false);
                    }
                }
            }
            catch { }
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run", true))
                {
                    if (key != null)
                    {
                        foreach (var name in new[] { "流光", "拾字", "shizi" }) key.DeleteValue(name, false);
                    }
                }
            }
            catch { }
            DeleteLogonTask();
        }

        private static void DeleteLogonTask()
        {
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "schtasks.exe"),
                    Arguments = "/delete /tn \"Flowlight Autostart\" /f",
                    CreateNoWindow = true,
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true
                };
                using (var proc = Process.Start(psi))
                {
                    if (proc != null) proc.WaitForExit(5000);
                }
            }
            catch { }
        }

        private static void DeleteUserData(string installDir)
        {
            var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            // 中转站自定义副本目录指针。
            TryDeletePathFromFile(Path.Combine(installDir, "data", "transfer", "storage.txt"));
            // 分类存储自定义路径列表。
            TryDeletePathsFromListFile(Path.Combine(appData, "shizi-uninstall-paths.txt"));
            // 用户自定义数据目录指针。
            TryDeletePathsFromListFile(Path.Combine(appData, "shizi-location.txt"));
            TryDeletePathsFromListFile(Path.Combine(appData, "bsub-desktop-location.txt"));
            TryDeletePathsFromListFile(Path.Combine(appData, "shizi-cleanup.txt"));
            TryDeletePathsFromListFile(Path.Combine(appData, "bsub-desktop-cleanup.txt"));
            foreach (var path in new[]
            {
                Path.Combine(installDir, "data"),
                Path.Combine(local, "Flowlight", "data"),
                Path.Combine(appData, "shizi"),
                Path.Combine(appData, "bsub-desktop"),
                Path.Combine(local, "shizi"),
                Path.Combine(local, "bsub-desktop"),
                Path.Combine(local, "shizi-updater"),
                Path.Combine(local, "bsub-desktop-updater"),
                Path.Combine(local, "Flowlight", "installer-temp")
            })
            {
                TryDeleteDirectory(path);
            }
            foreach (var name in new[] { "shizi-location.txt", "bsub-desktop-location.txt", "shizi-cleanup.txt", "bsub-desktop-cleanup.txt", "shizi-uninstall-paths.txt" })
            {
                try { File.Delete(Path.Combine(appData, name)); } catch { }
            }
        }

        private static void TryDeletePathFromFile(string file)
        {
            try
            {
                if (!File.Exists(file)) return;
                var value = File.ReadAllText(file).Trim();
                if (value.Length > 3) TryDeleteDirectory(value);
                File.Delete(file);
            }
            catch { }
        }

        private static void TryDeletePathsFromListFile(string file)
        {
            try
            {
                if (!File.Exists(file)) return;
                foreach (var raw in File.ReadAllLines(file))
                {
                    var value = raw.Trim();
                    if (value.Length > 3) TryDeleteDirectory(value);
                }
            }
            catch { }
        }

        private static void TryDeleteDirectory(string path)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(path)) return;
                if (Directory.Exists(path)) Directory.Delete(path, true);
                else if (File.Exists(path)) File.Delete(path);
            }
            catch { }
        }

        private static void DeleteDirectoryContents(string dir)
        {
            try
            {
                if (!Directory.Exists(dir)) return;
                foreach (var entry in Directory.GetFileSystemEntries(dir))
                {
                    try
                    {
                        if (Directory.Exists(entry)) Directory.Delete(entry, true);
                        else File.Delete(entry);
                    }
                    catch { }
                }
            }
            catch { }
        }

        private static void ScheduleRemoveDirectory(string dir)
        {
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = "/c ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"" + dir + "\"",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                });
            }
            catch { }
        }

        private static void CopyDirectory(string source, string target)
        {
            Directory.CreateDirectory(target);
            foreach (var file in Directory.GetFiles(source))
            {
                File.Copy(file, Path.Combine(target, Path.GetFileName(file)), true);
            }
            foreach (var dir in Directory.GetDirectories(source))
            {
                CopyDirectory(dir, Path.Combine(target, Path.GetFileName(dir)));
            }
        }
    }

    internal sealed class UninstallerWindow : Window
    {
        private const double Corner = 36;
        private readonly Brush _bg = Gradient("#F8F9FF", "#E9EDFF");
        private readonly Brush _panel = Gradient("#F0EEFF", "#D9E0FF");
        private readonly Brush _card = Gradient("#FFFFFF", "#F5F7FF");
        private readonly Brush _text = Brush("#171A33");
        private readonly Brush _muted = Brush("#626A8A");
        private readonly Brush _accent = Brush("#5B5BFF");
        private readonly string _installDir;
        private readonly CheckBox _deleteData = new CheckBox();
        private readonly TextBlock _status = new TextBlock();
        private readonly Button _uninstallButton = new Button();
        private readonly Button _cancelButton = new Button();

        public UninstallerWindow(string installDir)
        {
            _installDir = installDir;
            Title = "卸载 流光";
            Width = 860;
            Height = 540;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            FontFamily = new FontFamily("Microsoft YaHei UI");
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
            UseLayoutRounding = true;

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
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(290) });
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            root.Child = layout;

            var brand = BuildBrandPanel();
            Grid.SetColumn(brand, 0);
            layout.Children.Add(brand);

            var content = new Border
            {
                Background = _card,
                CornerRadius = new CornerRadius(0, Corner, Corner, 0),
                Padding = new Thickness(42, 34, 38, 30)
            };
            Grid.SetColumn(content, 1);
            layout.Children.Add(content);

            var stack = new StackPanel { Margin = new Thickness(0, 10, 0, 0) };
            content.Child = stack;
            stack.Children.Add(new TextBlock { Text = "卸载 流光", Foreground = _text, FontSize = 30, FontWeight = FontWeights.Bold });
            stack.Children.Add(new TextBlock
            {
                Text = "将移除程序文件、快捷方式和系统注册信息。",
                Foreground = _muted,
                FontSize = 14,
                Margin = new Thickness(0, 10, 0, 0)
            });
            stack.Children.Add(new TextBlock
            {
                Text = "个人数据包括设置、资料库、笔记、任务、白板、中转站、缓存和登录状态。",
                Foreground = _muted,
                FontSize = 13,
                LineHeight = 22,
                Margin = new Thickness(0, 28, 0, 0)
            });
            _deleteData.Content = "同时删除个人数据（彻底清理）";
            _deleteData.IsChecked = true;
            _deleteData.Style = CheckBoxStyle();
            _deleteData.Foreground = _text;
            _deleteData.FontSize = 13;
            _deleteData.Margin = new Thickness(0, 14, 0, 0);
            _deleteData.Cursor = Cursors.Hand;
            stack.Children.Add(_deleteData);
            stack.Children.Add(new TextBlock
            {
                Text = "取消勾选可保留个人数据；之后重新安装流光时仍可继续使用。",
                Foreground = _muted,
                FontSize = 12,
                Margin = new Thickness(0, 10, 0, 0)
            });
            _status.Text = "";
            _status.Foreground = _accent;
            _status.FontSize = 13;
            _status.Margin = new Thickness(0, 18, 0, 0);
            stack.Children.Add(_status);

            var footer = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 32, 0, 0) };
            _cancelButton.Content = "取消";
            _cancelButton.Style = ButtonStyle(false);
            _cancelButton.Height = 44;
            _cancelButton.MinWidth = 92;
            _cancelButton.Margin = new Thickness(0, 0, 10, 0);
            _cancelButton.Click += (s, e) => Close();
            _uninstallButton.Content = "卸载";
            _uninstallButton.Style = ButtonStyle(true);
            _uninstallButton.Height = 44;
            _uninstallButton.MinWidth = 116;
            _uninstallButton.Click += async (s, e) => await StartUninstallAsync();
            footer.Children.Add(_cancelButton);
            footer.Children.Add(_uninstallButton);
            stack.Children.Add(footer);

            Content = root;
            PreviewKeyDown += (s, e) => { if (e.Key == Key.Escape) Close(); };
        }

        private Border BuildBrandPanel()
        {
            var panel = new Border
            {
                Background = _panel,
                CornerRadius = new CornerRadius(Corner, 0, 0, Corner),
                BorderBrush = Brush("#D9DEFF"),
                BorderThickness = new Thickness(0, 0, 1, 0)
            };
            panel.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) { try { DragMove(); } catch { } } };
            var grid = new Grid();
            panel.Child = grid;
            var stack = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(38, 0, 30, 30) };
            var icon = new Image
            {
                Source = LoadBitmap("app-icon.png"),
                Width = 92,
                Height = 92,
                HorizontalAlignment = HorizontalAlignment.Left
            };
            RenderOptions.SetBitmapScalingMode(icon, BitmapScalingMode.HighQuality);
            stack.Children.Add(icon);
            stack.Children.Add(new TextBlock { Text = "流光", Foreground = _text, FontSize = 38, FontWeight = FontWeights.Bold, Margin = new Thickness(0, 22, 0, 0) });
            stack.Children.Add(new TextBlock { Text = "FLOWLIGHT", Foreground = _accent, FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(3, 2, 0, 0) });
            stack.Children.Add(new TextBlock { Text = "网页、字幕与笔记的\n随身工作台", Foreground = Brush("#3F456B"), FontSize = 15, LineHeight = 25, Margin = new Thickness(0, 24, 0, 0) });
            grid.Children.Add(stack);
            grid.Children.Add(new TextBlock
            {
                Text = "FLOWLIGHT  ·  UNINSTALL",
                Foreground = Brush("#7A82AA"),
                FontSize = 10,
                VerticalAlignment = VerticalAlignment.Bottom,
                Margin = new Thickness(40, 0, 0, 28)
            });
            return panel;
        }

        private async Task StartUninstallAsync()
        {
            _uninstallButton.IsEnabled = false;
            _cancelButton.IsEnabled = false;
            _deleteData.IsEnabled = false;
            _status.Text = "正在卸载流光，请稍候…";
            try
            {
                var keepData = _deleteData.IsChecked != true;
                await Task.Run(() => Program.Uninstall(_installDir, keepData));
                Close();
            }
            catch (Exception ex)
            {
                _status.Text = "卸载没有完成：" + ex.Message;
                _uninstallButton.IsEnabled = true;
                _cancelButton.IsEnabled = true;
                _deleteData.IsEnabled = true;
            }
        }

        private static Brush Brush(string hex)
        {
            var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
            brush.Freeze();
            return brush;
        }

        private static Brush Gradient(string from, string to)
        {
            var brush = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(1, 1) };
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

        private static Style ButtonStyle(bool primary)
        {
            var style = new Style(typeof(Button));
            var border = new FrameworkElementFactory(typeof(Border));
            border.SetValue(Border.CornerRadiusProperty, new CornerRadius(14));
            border.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            border.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            border.SetBinding(Border.BorderBrushProperty, new System.Windows.Data.Binding("BorderBrush") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            border.SetBinding(Border.PaddingProperty, new System.Windows.Data.Binding("Padding") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
            presenter.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            presenter.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            border.AppendChild(presenter);
            style.Setters.Add(new Setter(Control.TemplateProperty, new ControlTemplate(typeof(Button)) { VisualTree = border }));
            style.Setters.Add(new Setter(Control.CursorProperty, Cursors.Hand));
            style.Setters.Add(new Setter(Control.FontFamilyProperty, new FontFamily("Microsoft YaHei UI")));
            style.Setters.Add(new Setter(Control.FontSizeProperty, 14.0));
            style.Setters.Add(new Setter(Control.FontWeightProperty, FontWeights.SemiBold));
            style.Setters.Add(new Setter(Control.PaddingProperty, new Thickness(20, 0, 20, 0)));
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
            return style;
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
            style.Setters.Add(new Setter(Control.TemplateProperty, template));
            style.Setters.Add(new Setter(Control.ForegroundProperty, Brush("#242847")));
            style.Setters.Add(new Setter(Control.FontSizeProperty, 13.0));
            style.Setters.Add(new Setter(Control.CursorProperty, Cursors.Hand));
            return style;
        }
    }
}
