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

namespace LiuguangInstallerUi
{
    internal static class Program
    {
        [STAThread]
        public static int Main(string[] args)
        {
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
                .FirstOrDefault(n => n.EndsWith("liuguang-nsis.exe", StringComparison.OrdinalIgnoreCase));
            if (name == null) throw new InvalidOperationException("安装器资源缺失");
            var temp = Path.Combine(Path.GetTempPath(), "liuguang-setup-" + Guid.NewGuid().ToString("N") + ".exe");
            using (var input = asm.GetManifestResourceStream(name))
            using (var output = File.Create(temp))
            {
                if (input == null) throw new InvalidOperationException("安装器资源无法读取");
                input.CopyTo(output);
            }
            return temp;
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
            using (var process = Process.Start(psi))
            {
                if (process == null) return 1;
                process.WaitForExit();
                return process.ExitCode;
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
        private string _installDir = "";

        public InstallerWindow()
        {
            Title = "安装 流光";
            Width = 920;
            Height = 600;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            FontFamily = new FontFamily("Microsoft YaHei UI");
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
            UseLayoutRounding = true;

            _installDir = DefaultInstallDir();

            var root = new Border
            {
                Margin = new Thickness(18),
                CornerRadius = new CornerRadius(28),
                Background = _bg,
                BorderBrush = Brush("#FFFFFF"),
                BorderThickness = new Thickness(1),
                Effect = new DropShadowEffect { BlurRadius = 34, ShadowDepth = 8, Opacity = 0.45, Color = Colors.Black },
                ClipToBounds = true
            };
            var layout = new Grid();
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(320) });
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            root.Child = layout;

            var brand = BuildBrandPanel();
            Grid.SetColumn(brand, 0);
            layout.Children.Add(brand);

            var content = new Border { Background = _card, Padding = new Thickness(42, 34, 38, 30) };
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

        private static string DefaultInstallDir()
        {
            var overrideDir = Environment.GetEnvironmentVariable("LIUGUANG_INSTALL_DIR");
            if (!string.IsNullOrWhiteSpace(overrideDir)) return overrideDir;
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var fresh = Path.Combine(local, "Programs", "流光");
            var legacy = Path.Combine(local, "Programs", "shizi");
            // 已安装过 0.239/0.240 的用户默认原地升级，避免出现两个安装目录。
            if (File.Exists(Path.Combine(legacy, "流光.exe"))) return legacy;
            return fresh;
        }

        private Border BuildBrandPanel()
        {
            var panel = new Border { Background = _panel, CornerRadius = new CornerRadius(28, 0, 0, 28), BorderBrush = Brush("#D9DEFF"), BorderThickness = new Thickness(0, 0, 1, 0) };
            panel.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) { try { DragMove(); } catch { } } };
            var grid = new Grid();
            panel.Child = grid;

            var dots = new Canvas { IsHitTestVisible = false, ClipToBounds = true };
            var glow1 = new System.Windows.Shapes.Ellipse
            {
                Width = 260,
                Height = 260,
                Fill = Brush("#9FA8FF"),
                Opacity = 0.32,
                Effect = new BlurEffect { Radius = 70 }
            };
            Canvas.SetLeft(glow1, -80);
            Canvas.SetTop(glow1, -50);
            dots.Children.Add(glow1);
            var glow2 = new System.Windows.Shapes.Ellipse
            {
                Width = 200,
                Height = 200,
                Fill = Brush("#CDBDFF"),
                Opacity = 0.36,
                Effect = new BlurEffect { Radius = 60 }
            };
            Canvas.SetLeft(glow2, 170);
            Canvas.SetTop(glow2, 370);
            dots.Children.Add(glow2);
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
                Text = "LIUGUANG",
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
                Text = "FLOWLIGHT  ·  DESKTOP 0.240.1",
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
            stack.Children.Add(new TextBlock { Text = "选择安装位置，开始使用新的随身工作台。", Foreground = _muted, FontSize = 15, Margin = new Thickness(0, 10, 0, 0) });

            stack.Children.Add(new TextBlock { Text = "安装位置", Foreground = _text, FontSize = 14, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 34, 0, 8) });

            var row = new Grid();
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _pathBorder.Background = _field;
            _pathBorder.BorderBrush = _line;
            _pathBorder.BorderThickness = new Thickness(1);
            _pathBorder.CornerRadius = new CornerRadius(12);
            _pathBorder.Padding = new Thickness(14, 0, 14, 0);
            _pathBorder.Height = 46;

            _pathBox.Text = _installDir;
            _pathBox.Background = Brushes.Transparent;
            _pathBox.Foreground = _text;
            _pathBox.BorderThickness = new Thickness(0);
            _pathBox.FontSize = 14;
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

            var hint = new TextBlock { Text = "流光 0.240.1", Foreground = Brush("#7A82AA"), FontSize = 12, VerticalAlignment = VerticalAlignment.Center };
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
            stack.Children.Add(new TextBlock { Text = "流光已安装", Foreground = _text, FontSize = 30, FontWeight = FontWeights.Bold, Margin = new Thickness(0, 22, 0, 0) });
            stack.Children.Add(new TextBlock { Text = "网页、字幕与笔记，现在都收进流光。", Foreground = _muted, FontSize = 14, Margin = new Thickness(0, 10, 0, 0) });
            _launch.Content = "启动 流光";
            _launch.IsChecked = true;
            _launch.Foreground = _text;
            _launch.FontSize = 13;
            _launch.Margin = new Thickness(0, 28, 0, 0);
            _launch.VerticalContentAlignment = VerticalAlignment.Center;
            stack.Children.Add(_launch);
            var done = new Button
            {
                Content = "完成",
                Style = ButtonStyle(true, false),
                Height = 44,
                Width = 150,
                HorizontalAlignment = HorizontalAlignment.Left,
                Margin = new Thickness(0, 34, 0, 0)
            };
            done.Click += (s, e) =>
            {
                if (_launch.IsChecked == true)
                {
                    try
                    {
                        var exe = Path.Combine(_installDir, "流光.exe");
                        if (File.Exists(exe)) Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true });
                    }
                    catch { }
                }
                Close();
            };
            stack.Children.Add(done);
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
                    _pathBox.Text = dialog.SelectedPath;
                }
            }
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
                dir = Path.GetFullPath(dir);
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
                var code = await Task.Run(() => Program.RunInnerInstaller(inner, "/S /D=" + dir));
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
            border.SetValue(Border.CornerRadiusProperty, new CornerRadius(12));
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
