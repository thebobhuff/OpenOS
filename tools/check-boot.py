"""Exercise the watch shell over QEMU's serial console."""

import os
import re
import selectors
import subprocess
import sys
import time


def wait_for(console, vm, pattern, timeout=15):
    deadline = time.monotonic() + timeout
    output = bytearray()
    while time.monotonic() < deadline:
        if not console.select(deadline - time.monotonic()):
            break
        chunk = os.read(vm.stdout.fileno(), 4096)
        if not chunk:
            break
        output.extend(chunk)
        match = re.search(pattern, output)
        if match:
            return match
    raise RuntimeError(f"Expected {pattern!r}. Serial output: {output[-4000:]!r}")


def check_session(command, check):
    with subprocess.Popen(
        command,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    ) as vm, selectors.DefaultSelector() as console:
        try:
            console.register(vm.stdout, selectors.EVENT_READ)
            def send(keys):
                vm.stdin.write(keys)
                vm.stdin.flush()

            def receive(pattern, timeout=15):
                return wait_for(console, vm, pattern, timeout)

            check(send, receive)
            send(b"q")
            receive(rb"Powering off")
            if vm.wait(timeout=5) != 0:
                raise RuntimeError(f"QEMU exited with status {vm.returncode}")
        finally:
            if vm.poll() is None:
                vm.kill()


def check_terminal(send, receive):
    clock = rb"Clock\r?\n\d{2}:\d{2}:\d{2} UTC"
    receive(rb"BobOS")
    receive(clock)
    send(b"s")
    receive(rb"Linux [^\r\n]+ \(aarch64\)\r?\nUptime: \d+ s")
    send(b"b")
    receive(clock)


def check_menu(send, receive):
    receive(rb"@boot\tBobOS")
    receive(rb"@watch\tclock\t2\t0\t")
    send(b"m")
    receive(rb"@watch\tmenu\t2\t0\r?\n")
    send(b"2")
    receive(rb"@watch\ttimer\t2\t0\t60\tReady\t0")
    send(b"2")
    receive(rb"@watch\ttimer\t2\t0\t300\tReady\t1")
    send(b"x")
    receive(rb"@watch\ttimer\t2\t0\t299\tRunning\t1")
    send(b"b2")
    seconds = receive(rb"@watch\ttimer\t2\t0\t(29[0-9])\tRunning\t1").group(1)
    send(b"x")
    paused = receive(rb"@watch\ttimer\t2\t0\t(29[0-9])\tPaused\t1").group(1)
    assert int(paused) <= int(seconds)
    receive(rb"@watch\ttimer\t2\t0\t" + paused + rb"\tPaused\t1")
    send(b"r")
    receive(rb"@watch\ttimer\t2\t0\t300\tReady\t1")
    send(b"b3x")
    receive(rb"@watch\tstopwatch\t2\t0\t[1-9]\d*\t1")
    send(b"x")
    receive(rb"@watch\tstopwatch\t2\t0\t[1-9]\d*\t0")
    send(b"r")
    receive(rb"@watch\tstopwatch\t2\t0\t0\t0")
    send(b"b41f")
    receive(rb"@watch\tdisplay\t0\t1\r?\n")
    send(b"b1")
    receive(rb"@watch\tclock\t0\t1\t\d{2}:\d{2}:\d{2}\t[^\t]+\t(?:AM|PM)")
    send(b"m5")
    receive(rb"@watch\tsystem\t0\t1\t[^\t]+\taarch64\t\d+")
    send(b"b")
    receive(rb"@watch\tmenu\t0\t1\r?\n")
    send(b"6")
    receive(rb"@watch\tfaces\t0\t1\t[^\r\n]+\tmeridian\r?\n")
    send(b"b")
    receive(rb"@watch\tmenu\t0\t1\r?\n")
    send(b"1v")
    receive(rb"@watch\tfaces\t0\t1\t[^\r\n]+\tmeridian\r?\n")
    send(b"b")
    receive(rb"@watch\tclock\t0\t1\t[^\r\n]+\tmeridian\r?\n")
    selections = [
        (b"2", b"observatory"), (b"3", b"relay"), (b"4", b"paper"),
        (b"5", b"caliber"), (b"6", b"regulator"), (b"7", b"pace"), (b"8", b"altitude"),
        (b"9", b"pipboy"), (b"0", b"starraid"), (b"-", b"blockdrop"), (b"=", b"jumpbit"),
        (b"1", b"meridian"),
    ]
    for key, face in selections:
        send(b"v" + key)
        receive(rb"@watch\tclock\t0\t1\t[^\r\n]+\t" + face + rb"\r?\n")
    send(b"m7")
    receive(rb"@watch\tconnectivity\t0\t1\t0\t0\t0")
    send(b"1xy")
    receive(rb"@watch\tbluetooth\t0\t1\t1\tsimulated")
    send(b"+")
    receive(rb"@watch\tbluetooth\t0\t1\t1\thost")
    send(b"!")
    receive(rb"@watch\tbluetooth\t0\t1\t1\tdisconnected")
    send(b"xb2x1")
    receive(rb"@watch\tnfc\t0\t1\t1\ttext\tGalaxy OS\r?\n")
    send(b"2")
    receive(rb"@watch\tnfc\t0\t1\t1\turi\thttps://example\.com\r?\n")
    tag = bytes([0xd1, 1, 6, ord("T"), 2]) + b"enHi!"
    send(b"@" + tag.hex().encode("ascii") + b"\n")
    receive(rb"@watch\tnfc\t0\t1\t1\ttext\tHi!\r?\n")
    send(b"@" + tag[:-1].hex().encode("ascii") + b"\n")
    receive(rb"@watch\tnfc\t0\t1\t1\tinvalid\t")
    send(b"x")
    receive(rb"@watch\tnfc\t0\t1\t0\tempty\t")
    send(b"m8")
    receive(rb"@watch\tmuse\t0\t1\r?\n")
    send(b"b")
    receive(rb"@watch\tmenu\t0\t1\r?\n")
    send(b"73")
    receive(rb"@watch\twifi\t0\t1\toff\t-1")
    send(b"x")
    receive(rb"@watch\twifi\t0\t1\tscanning\t-1")
    receive(rb"@watch\twifi\t0\t1\tavailable\t-1\tWorkshop\tTrackside\tGuest Lab")
    send(b"2")
    receive(rb"@watch\twifi\t0\t1\tjoining\t1")
    receive(rb"@watch\twifi\t0\t1\tconnected\t1")
    send(b"y")
    receive(rb"@watch\twifi\t0\t1\tscanning\t1")
    receive(rb"@watch\twifi\t0\t1\tconnected\t1")
    send(b"r")
    receive(rb"@watch\twifi\t0\t1\tavailable\t-1")
    send(b"x")
    receive(rb"@watch\twifi\t0\t1\toff\t-1")
    send(b"m9")
    receive(rb"@watch\tweather\t0\t1\r?\n")
    send(b"b0")
    receive(rb"@watch\tupdates\t0\t1\r?\n")
    send(b"m-")
    receive(rb"@watch\thardware\t0\t1\r?\n")
    send(b"2x")
    receive(rb"@hardware\t1\t(?:[^\t\r\n]+\t){8}1\t")
    send(b"b3x")
    receive(rb"@hardware\t2\t(?:[^\t\r\n]+\t){9}460\t1014\t")
    send(b"b8x")
    receive(rb"@display\t\d+\t1\t[^\t\r\n]+\t84\t1\r?\n")
    send(b"m1")
    receive(rb"@display\t\d+\t1\t[^\t\r\n]+\t84\t1\r?\n@watch\tclock\t")


def check_display(send, receive):
    receive(rb"@display\t(?:14\d{3}|15000)\t1\tboot\t68\t0\r?\n")
    receive(rb"@display\t0\t1\tboot", timeout=18)
    send(b"*")
    receive(rb"@display\t0\t1\tboot")
    send(b"~")
    receive(rb"@display\t(?:14\d{3}|15000)\t1\twrist")
    send(b"m4t")
    receive(rb"@display\t\d+\t0\twrist")


def check_watch7(command):
    with subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT) as vm, selectors.DefaultSelector() as console:
        try:
            console.register(vm.stdout, selectors.EVENT_READ)
            wait_for(console, vm,
                     rb"BobOS native bring-up target=SM-L315U\r?\n"
                     rb"kernel=[^\r\n]+ architecture=aarch64\r?\n"
                     rb"board=[^\r\n]+\r?\n"
                     rb"drm_connectors=\d+\r?\nframebuffers=\d+\r?\ninput_devices=\d+\r?\n"
                     rb"battery=unavailable\r?\nBobOS native probe complete\r?\n")
        finally:
            vm.terminate()
            vm.wait(timeout=5)
    print("PASS: SM-L315U initramfs reached PID 1 and reported ARM64 board and driver inventory in QEMU")


def main():
    if sys.argv[1:2] == ["--watch7"]:
        check_watch7(sys.argv[2:])
        return
    check_session(sys.argv[1:], check_terminal)
    print("PASS: ARM64 boot, clock, system screen, back navigation, power off")
    command = [*sys.argv[1:-1], sys.argv[-1] + " -- --preview"]
    check_session(command, check_menu)
    print("PASS: launcher, faces, radios, Muse, Weather, Updates, diagnostics and battery telemetry")
    check_session(command, check_display)
    print("PASS: 15-second display timeout, jostle rejection, wrist-raise wake and wrist toggle")


if __name__ == "__main__":
    main()
