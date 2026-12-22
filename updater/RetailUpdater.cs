using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class Program
{
    private static string logPath = "";

    private static void Log(string message)
    {
        try
        {
            if (string.IsNullOrEmpty(logPath)) return;
            string directory = Path.GetDirectoryName(logPath);
            if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
            File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + message + Environment.NewLine, Encoding.UTF8);
        }
        catch
        {
        }
    }

    private static Dictionary<string, string> ParseArgs(string[] args)
    {
        var parsed = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (int index = 0; index < args.Length; index++)
        {
            string key = args[index];
            if (!key.StartsWith("--")) continue;
            key = key.Substring(2);
            if (index + 1 < args.Length && !args[index + 1].StartsWith("--"))
            {
                parsed[key] = args[++index];
            }
            else
            {
                parsed[key] = "1";
            }
        }
        return parsed;
    }

    private static string Sha256(string file)
    {
        using (var sha = SHA256.Create())
        using (var stream = File.OpenRead(file))
        {
            byte[] hash = sha.ComputeHash(stream);
            var builder = new StringBuilder();
            foreach (byte value in hash) builder.Append(value.ToString("x2"));
            return builder.ToString();
        }
    }

    private static bool WaitForExit(int pid, int timeoutMs)
    {
        try
        {
            using (Process process = Process.GetProcessById(pid))
            {
                if (!process.WaitForExit(timeoutMs))
                {
                    Log("Timeout menunggu proses lama PID " + pid);
                    return false;
                }
                return true;
            }
        }
        catch (ArgumentException)
        {
            return true;
        }
        catch (Exception error)
        {
            Log("Gagal menunggu proses lama: " + error.Message);
            return true;
        }
    }

    private static void MoveOrCopy(string source, string target)
    {
        try
        {
            File.Move(source, target);
        }
        catch (IOException)
        {
            File.Copy(source, target, true);
            File.Delete(source);
        }
    }

    private static void StartTarget(string target)
    {
        var info = new ProcessStartInfo();
        info.FileName = target;
        info.WorkingDirectory = Path.GetDirectoryName(target) ?? ".";
        info.UseShellExecute = true;
        Process.Start(info);
    }

    private static int Main(string[] args)
    {
        if (args.Length == 0 || Array.IndexOf(args, "--help") >= 0)
        {
            try
            {
                MessageBox.Show(
                    "RetailUpdater dijalankan otomatis oleh RetailServer saat memasang update.\r\n\r\n" +
                    "Tidak perlu dibuka manual. Buka RetailServer.exe lalu masuk ke Pengaturan > Pembaruan Aplikasi.",
                    "Retail Workbench - Pembaruan",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
            }
            catch
            {
            }
            return 0;
        }

        Dictionary<string, string> options = ParseArgs(args);
        string log;
        if (options.TryGetValue("log", out log)) logPath = log;

        string pidText, target, source, sha, restart;
        if (!options.TryGetValue("pid", out pidText) ||
            !options.TryGetValue("target", out target) ||
            !options.TryGetValue("source", out source) ||
            !options.TryGetValue("sha256", out sha))
        {
            Log("Argumen updater tidak lengkap.");
            return 2;
        }
        if (!options.TryGetValue("restart", out restart)) restart = target;
        int pid;
        if (!int.TryParse(pidText, out pid)) return 2;

        try
        {
            target = Path.GetFullPath(target);
            source = Path.GetFullPath(source);
            restart = Path.GetFullPath(restart);
        }
        catch (Exception error)
        {
            Log("Path tidak valid: " + error.Message);
            return 2;
        }

        string old = target + ".old";
        Log("Memulai update: PID lama " + pid + ", target " + target);
        if (!WaitForExit(pid, 60000)) return 3;

        bool movedOld = false;
        try
        {
            if (!File.Exists(source)) throw new Exception("File update tidak ditemukan: " + source);
            string actual = Sha256(source);
            if (!string.Equals(actual, sha, StringComparison.OrdinalIgnoreCase)) throw new Exception("Checksum file update tidak cocok.");
            if (File.Exists(old))
            {
                try { File.Delete(old); } catch { }
            }
            if (File.Exists(target))
            {
                File.Move(target, old);
                movedOld = true;
            }
            for (int attempt = 0; attempt < 30; attempt++)
            {
                try
                {
                    MoveOrCopy(source, target);
                    break;
                }
                catch (IOException)
                {
                    if (attempt == 29) throw;
                    Thread.Sleep(500);
                }
            }
            if (!File.Exists(target)) throw new Exception("File target baru tidak ditemukan setelah penggantian.");
            Log("Penggantian file selesai.");
        }
        catch (Exception error)
        {
            Log("Penggantian gagal: " + error.Message);
            try
            {
                if (!File.Exists(target) && movedOld && File.Exists(old)) File.Move(old, target);
            }
            catch (Exception rollbackError)
            {
                Log("Rollback file gagal: " + rollbackError.Message);
            }
            return 6;
        }

        if (options.ContainsKey("no-restart"))
        {
            Log("Mode no-restart selesai.");
            return 0;
        }

        Process started = null;
        try
        {
            var info = new ProcessStartInfo();
            info.FileName = restart;
            info.WorkingDirectory = Path.GetDirectoryName(restart) ?? ".";
            info.UseShellExecute = true;
            started = Process.Start(info);
            if (started != null)
            {
                Thread.Sleep(3500);
                if (started.HasExited)
                {
                    if (started.ExitCode == 0)
                    {
                        Log("Proses baru melakukan handoff console (exit 0).");
                        return 0;
                    }
                    throw new Exception("Proses baru berhenti dengan kode " + started.ExitCode);
                }
            }
            Log("Update berhasil dijalankan.");
            return 0;
        }
        catch (Exception error)
        {
            Log("Menjalankan versi baru gagal: " + error.Message);
            try
            {
                try { if (File.Exists(target)) File.Delete(target); } catch { }
                if (File.Exists(old))
                {
                    File.Move(old, target);
                    Log("Rollback ke versi lama selesai.");
                }
                StartTarget(target);
            }
            catch (Exception rollbackError)
            {
                Log("Rollback gagal: " + rollbackError.Message);
            }
            return 7;
        }
    }
}
