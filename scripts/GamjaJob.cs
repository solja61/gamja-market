using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public static class GamjaJob {
    [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr OpenJobObject(uint access, bool inherit, string name);
    [DllImport("kernel32", SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr data, int size);
    [DllImport("kernel32", SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32", SetLastError=true)]
    static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool member);
    [DllImport("kernel32", SetLastError=true)]
    static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32", SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job, int kind, [Out] byte[] data, int size, IntPtr length);
    [DllImport("kernel32")]
    public static extern bool CloseHandle(IntPtr handle);

    public static IntPtr Open(string name) {
        IntPtr job = OpenJobObject(0xD, false, name); // assign, query, terminate
        int error = Marshal.GetLastWin32Error();
        if (job == IntPtr.Zero && error != 2) throw new Win32Exception(error);
        return job;
    }

    public static IntPtr Create(string name) {
        IntPtr job = CreateJobObject(IntPtr.Zero, name);
        int error = Marshal.GetLastWin32Error();
        if (job == IntPtr.Zero) throw new Win32Exception(error);
        try {
            if (error == 183) throw new InvalidOperationException("Job already exists");
            // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, LimitFlags at offset 16.
            byte[] limits = new byte[IntPtr.Size == 8 ? 144 : 112];
            BitConverter.GetBytes(0x2000).CopyTo(limits, 16); // KILL_ON_JOB_CLOSE
            GCHandle pin = GCHandle.Alloc(limits, GCHandleType.Pinned);
            try {
                if (!SetInformationJobObject(job, 9, pin.AddrOfPinnedObject(), limits.Length))
                    throw new Win32Exception();
            } finally { pin.Free(); }
            return job;
        } catch { CloseHandle(job); throw; }
    }

    public static void Join(IntPtr job) {
        if (!AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle))
            throw new Win32Exception();
    }

    public static bool Contains(IntPtr job, int id) {
        using (Process p = Process.GetProcessById(id)) {
            bool member;
            if (!IsProcessInJob(p.Handle, job, out member)) throw new Win32Exception();
            return member;
        }
    }

    public static void Stop(IntPtr job) {
        if (!TerminateJobObject(job, 1)) throw new Win32Exception();
        // JOBOBJECT_BASIC_ACCOUNTING_INFORMATION.ActiveProcesses
        byte[] info = new byte[48];
        for (int attempt = 0; attempt < 100; attempt++) {
            if (!QueryInformationJobObject(job, 1, info, info.Length, IntPtr.Zero))
                throw new Win32Exception();
            if (BitConverter.ToUInt32(info, 40) == 0) return;
            Thread.Sleep(50);
        }
        throw new TimeoutException("Managed processes did not exit in five seconds.");
    }
}
