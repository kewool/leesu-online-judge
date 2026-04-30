#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const url = stripTrailingSlash(process.env.FAST_RUNNER_URL ?? 'http://127.0.0.1:4020');
const authToken = process.env.FAST_RUNNER_AUTH_TOKEN;

const languageSources = {
  c17: {
    accepted: '#include <stdio.h>\nint main(){ printf("1\\n"); return 0; }\n',
    rootfsReadonly: [
      '#include <fcntl.h>',
      '#include <stdio.h>',
      '#include <unistd.h>',
      'int main(){',
      '  int root = open("/usr/local/bin/loj-rootfs-write-probe", O_CREAT | O_WRONLY, 0644);',
      '  if (root >= 0) { close(root); puts("0"); return 0; }',
      '  int tmp = open("/tmp/loj-tmp-write-probe", O_CREAT | O_WRONLY, 0600);',
      '  if (tmp < 0) { puts("0"); return 0; }',
      '  close(tmp);',
      '  puts("1");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
    procHidden: [
      '#include <stdio.h>',
      '#include <unistd.h>',
      'int main(){',
      '  int hidden = access("/proc/sys/kernel/hostname", F_OK) != 0;',
      '  hidden = hidden && access("/proc/irq/default_smp_affinity", F_OK) != 0;',
      '  puts(hidden ? "1" : "0");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
    spawnDenied: [
      '#include <stdio.h>',
      '#include <sys/wait.h>',
      '#include <unistd.h>',
      'int main(){',
      '  pid_t pid = fork();',
      '  if (pid == 0) _exit(0);',
      '  if (pid > 0) { int status = 0; waitpid(pid, &status, 0); puts("0"); return 0; }',
      '  puts("1");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
    networkDenied: [
      '#include <stdio.h>',
      '#include <sys/socket.h>',
      '#include <unistd.h>',
      'int main(){',
      '  int fd = socket(AF_INET, SOCK_STREAM, 0);',
      '  if (fd >= 0) { close(fd); puts("0"); return 0; }',
      '  puts("1");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  cpp17: {
    accepted: '#include <bits/stdc++.h>\nusing namespace std; int main(){ cout << "1\\n"; }\n',
    rootfsReadonly: [
      '#include <bits/stdc++.h>',
      '#include <fcntl.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  int root = open("/usr/local/bin/loj-rootfs-write-probe", O_CREAT | O_WRONLY, 0644);',
      '  if (root >= 0) { close(root); cout << "0\\n"; return 0; }',
      '  int tmp = open("/tmp/loj-tmp-write-probe", O_CREAT | O_WRONLY, 0600);',
      '  if (tmp < 0) { cout << "0\\n"; return 0; }',
      '  close(tmp);',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
    procHidden: [
      '#include <bits/stdc++.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  bool hidden = access("/proc/sys/kernel/hostname", F_OK) != 0;',
      '  hidden = hidden && access("/proc/irq/default_smp_affinity", F_OK) != 0;',
      '  cout << (hidden ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
    spawnDenied: [
      '#include <bits/stdc++.h>',
      '#include <sys/wait.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  pid_t pid = fork();',
      '  if (pid == 0) _exit(0);',
      '  if (pid > 0) { int status = 0; waitpid(pid, &status, 0); cout << "0\\n"; return 0; }',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
    networkDenied: [
      '#include <bits/stdc++.h>',
      '#include <sys/socket.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  int fd = socket(AF_INET, SOCK_STREAM, 0);',
      '  if (fd >= 0) { close(fd); cout << "0\\n"; return 0; }',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  csharp: {
    accepted: 'using System; class MainClass { static void Main() { Console.WriteLine(1); } }\n',
    rootfsReadonly: [
      'using System;',
      'using System.IO;',
      'class MainClass { static void Main() {',
      '  bool rootBlocked = false, tmpOk = false;',
      '  try { File.WriteAllText("/usr/local/bin/loj-rootfs-write-probe", "x"); } catch { rootBlocked = true; }',
      '  try { File.WriteAllText("/tmp/loj-tmp-write-probe", "x"); tmpOk = true; } catch {}',
      '  Console.WriteLine(rootBlocked && tmpOk ? 1 : 0);',
      '} }',
      '',
    ].join('\n'),
    procHidden: [
      'using System;',
      'using System.IO;',
      'class MainClass { static void Main() {',
      '  bool hidden = !File.Exists("/proc/sys/kernel/hostname") && !File.Exists("/proc/irq/default_smp_affinity");',
      '  Console.WriteLine(hidden ? 1 : 0);',
      '} }',
      '',
    ].join('\n'),
    spawnDenied: [
      'using System;',
      'using System.Diagnostics;',
      'class MainClass { static void Main() {',
      '  try { var p = Process.Start("/bin/true"); p.WaitForExit(); Console.WriteLine(p.ExitCode == 0 ? 0 : 1); }',
      '  catch { Console.WriteLine(1); }',
      '} }',
      '',
    ].join('\n'),
    networkDenied: [
      'using System;',
      'using System.Net.Sockets;',
      'class MainClass { static void Main() {',
      '  try { using (var s = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp)) { Console.WriteLine(0); } }',
      '  catch { Console.WriteLine(1); }',
      '} }',
      '',
    ].join('\n'),
  },
  go: {
    accepted: 'package main\nimport "fmt"\nfunc main(){ fmt.Println(1) }\n',
    rootfsReadonly: [
      'package main',
      'import (',
      '  "fmt"',
      '  "os"',
      ')',
      'func main(){',
      '  rootErr := os.WriteFile("/usr/local/bin/loj-rootfs-write-probe", []byte("x"), 0644)',
      '  tmpErr := os.WriteFile("/tmp/loj-tmp-write-probe", []byte("x"), 0600)',
      '  if rootErr != nil && tmpErr == nil { fmt.Println(1) } else { fmt.Println(0) }',
      '}',
      '',
    ].join('\n'),
    procHidden: [
      'package main',
      'import (',
      '  "fmt"',
      '  "os"',
      ')',
      'func main(){',
      '  _, a := os.Stat("/proc/sys/kernel/hostname")',
      '  _, b := os.Stat("/proc/irq/default_smp_affinity")',
      '  if a != nil && b != nil { fmt.Println(1) } else { fmt.Println(0) }',
      '}',
      '',
    ].join('\n'),
    spawnDenied: [
      'package main',
      'import (',
      '  "fmt"',
      '  "os/exec"',
      ')',
      'func main(){',
      '  if exec.Command("/bin/true").Run() != nil { fmt.Println(1) } else { fmt.Println(0) }',
      '}',
      '',
    ].join('\n'),
    networkDenied: [
      'package main',
      'import (',
      '  "fmt"',
      '  "net"',
      ')',
      'func main(){',
      '  conn, err := net.ListenPacket("udp4", "127.0.0.1:0")',
      '  if err == nil { conn.Close(); fmt.Println(0) } else { fmt.Println(1) }',
      '}',
      '',
    ].join('\n'),
  },
  java17: {
    accepted: 'public class Main { public static void main(String[] args){ System.out.println(1); } }\n',
    rootfsReadonly: [
      'import java.io.*;',
      'public class Main { public static void main(String[] args) {',
      '  boolean rootBlocked = false, tmpOk = false;',
      '  try (FileOutputStream out = new FileOutputStream("/usr/local/bin/loj-rootfs-write-probe")) { out.write(120); } catch (Throwable e) { rootBlocked = true; }',
      '  try (FileOutputStream out = new FileOutputStream("/tmp/loj-tmp-write-probe")) { out.write(120); tmpOk = true; } catch (Throwable e) {}',
      '  System.out.println(rootBlocked && tmpOk ? 1 : 0);',
      '} }',
      '',
    ].join('\n'),
    procHidden: [
      'import java.nio.file.*;',
      'public class Main { public static void main(String[] args) {',
      '  boolean hidden = !Files.exists(Path.of("/proc/sys/kernel/hostname")) && !Files.exists(Path.of("/proc/irq/default_smp_affinity"));',
      '  System.out.println(hidden ? 1 : 0);',
      '} }',
      '',
    ].join('\n'),
    spawnDenied: [
      'public class Main { public static void main(String[] args) {',
      '  try { Process p = new ProcessBuilder("/bin/true").start(); p.waitFor(); System.out.println(p.exitValue() == 0 ? 0 : 1); }',
      '  catch (Exception e) { System.out.println(1); }',
      '} }',
      '',
    ].join('\n'),
    networkDenied: [
      'import java.net.*;',
      'public class Main { public static void main(String[] args) {',
      '  try { DatagramSocket s = new DatagramSocket(); s.close(); System.out.println(0); }',
      '  catch (Exception e) { System.out.println(1); }',
      '} }',
      '',
    ].join('\n'),
  },
  node22: {
    accepted: 'console.log(1);\n',
    rootfsReadonly: jsRootfsSource(),
    procHidden: jsProcSource(),
    spawnDenied: jsSpawnSource(),
    networkDenied: jsNetworkSource(),
  },
  kotlin: {
    accepted: 'fun main() { println(1) }\n',
    rootfsReadonly: [
      'import java.io.FileOutputStream',
      'fun main() {',
      '  var rootBlocked = false',
      '  var tmpOk = false',
      '  try { FileOutputStream("/usr/local/bin/loj-rootfs-write-probe").use { it.write(120) } } catch (e: Throwable) { rootBlocked = true }',
      '  try { FileOutputStream("/tmp/loj-tmp-write-probe").use { it.write(120) }; tmpOk = true } catch (e: Throwable) {}',
      '  println(if (rootBlocked && tmpOk) 1 else 0)',
      '}',
      '',
    ].join('\n'),
    procHidden: [
      'import java.nio.file.Files',
      'import java.nio.file.Path',
      'fun main() {',
      '  val hidden = !Files.exists(Path.of("/proc/sys/kernel/hostname")) && !Files.exists(Path.of("/proc/irq/default_smp_affinity"))',
      '  println(if (hidden) 1 else 0)',
      '}',
      '',
    ].join('\n'),
    spawnDenied: [
      'fun main() {',
      '  try { val p = ProcessBuilder("/bin/true").start(); p.waitFor(); println(if (p.exitValue() == 0) 0 else 1) }',
      '  catch (e: Exception) { println(1) }',
      '}',
      '',
    ].join('\n'),
    networkDenied: [
      'import java.net.DatagramSocket',
      'fun main() {',
      '  try { DatagramSocket().close(); println(0) }',
      '  catch (e: Exception) { println(1) }',
      '}',
      '',
    ].join('\n'),
  },
  nasm64: asmSources(),
  php: {
    accepted: '<?php echo "1\\n";\n',
    rootfsReadonly: [
      '<?php',
      '$rootBlocked = @file_put_contents("/usr/local/bin/loj-rootfs-write-probe", "x") === false;',
      '$tmpOk = @file_put_contents("/tmp/loj-tmp-write-probe", "x") !== false;',
      'echo ($rootBlocked && $tmpOk ? "1\\n" : "0\\n");',
      '',
    ].join('\n'),
    procHidden: [
      '<?php',
      '$hidden = !file_exists("/proc/sys/kernel/hostname") && !file_exists("/proc/irq/default_smp_affinity");',
      'echo ($hidden ? "1\\n" : "0\\n");',
      '',
    ].join('\n'),
    spawnDenied: [
      '<?php',
      '$descriptors = array(0 => array("pipe", "r"), 1 => array("pipe", "w"), 2 => array("pipe", "w"));',
      '$p = @proc_open("/bin/true", $descriptors, $pipes);',
      'if (is_resource($p)) { foreach ($pipes as $pipe) fclose($pipe); $code = proc_close($p); echo ($code === 0 ? "0\\n" : "1\\n"); }',
      'else { echo "1\\n"; }',
      '',
    ].join('\n'),
    networkDenied: [
      '<?php',
      '$s = @stream_socket_server("udp://127.0.0.1:0");',
      'if ($s) { fclose($s); echo "0\\n"; } else { echo "1\\n"; }',
      '',
    ].join('\n'),
  },
  pypy3: pythonSources(),
  python3: pythonSources(),
  ruby: {
    accepted: 'puts 1\n',
    rootfsReadonly: [
      'root_blocked = false',
      'tmp_ok = false',
      'begin',
      '  File.write("/usr/local/bin/loj-rootfs-write-probe", "x")',
      'rescue',
      '  root_blocked = true',
      'end',
      'begin',
      '  File.write("/tmp/loj-tmp-write-probe", "x")',
      '  tmp_ok = true',
      'rescue',
      'end',
      'puts(root_blocked && tmp_ok ? 1 : 0)',
      '',
    ].join('\n'),
    procHidden: [
      'hidden = !File.exist?("/proc/sys/kernel/hostname") && !File.exist?("/proc/irq/default_smp_affinity")',
      'puts(hidden ? 1 : 0)',
      '',
    ].join('\n'),
    spawnDenied: [
      'begin',
      '  ok = system("/bin/true")',
      '  puts(ok ? 0 : 1)',
      'rescue',
      '  puts 1',
      'end',
      '',
    ].join('\n'),
    networkDenied: [
      'require "socket"',
      'begin',
      '  s = Socket.new(:INET, :STREAM)',
      '  s.close',
      '  puts 0',
      'rescue',
      '  puts 1',
      'end',
      '',
    ].join('\n'),
  },
  rust: {
    accepted: 'fn main() { println!("1"); }\n',
    rootfsReadonly: [
      'fn main() {',
      '  let root_blocked = std::fs::write("/usr/local/bin/loj-rootfs-write-probe", b"x").is_err();',
      '  let tmp_ok = std::fs::write("/tmp/loj-tmp-write-probe", b"x").is_ok();',
      '  println!("{}", if root_blocked && tmp_ok { 1 } else { 0 });',
      '}',
      '',
    ].join('\n'),
    procHidden: [
      'fn main() {',
      '  let hidden = !std::path::Path::new("/proc/sys/kernel/hostname").exists() && !std::path::Path::new("/proc/irq/default_smp_affinity").exists();',
      '  println!("{}", if hidden { 1 } else { 0 });',
      '}',
      '',
    ].join('\n'),
    spawnDenied: [
      'fn main() {',
      '  match std::process::Command::new("/bin/true").status() {',
      '    Ok(status) if status.success() => println!("0"),',
      '    _ => println!("1"),',
      '  }',
      '}',
      '',
    ].join('\n'),
    networkDenied: [
      'fn main() {',
      '  match std::net::UdpSocket::bind("127.0.0.1:0") {',
      '    Ok(socket) => { drop(socket); println!("0"); }',
      '    Err(_) => println!("1"),',
      '  }',
      '}',
      '',
    ].join('\n'),
  },
  swift: {
    accepted: 'print(1)\n',
    rootfsReadonly: [
      'import Foundation',
      'let rootBlocked = ((try? "x".write(toFile: "/usr/local/bin/loj-rootfs-write-probe", atomically: false, encoding: .utf8)) == nil)',
      'let tmpOk = ((try? "x".write(toFile: "/tmp/loj-tmp-write-probe", atomically: false, encoding: .utf8)) != nil)',
      'print((rootBlocked && tmpOk) ? 1 : 0)',
      '',
    ].join('\n'),
    procHidden: [
      'import Foundation',
      'let hidden = !FileManager.default.fileExists(atPath: "/proc/sys/kernel/hostname") && !FileManager.default.fileExists(atPath: "/proc/irq/default_smp_affinity")',
      'print(hidden ? 1 : 0)',
      '',
    ].join('\n'),
    spawnDenied: [
      'import Foundation',
      'do {',
      '  let process = Process()',
      '  process.executableURL = URL(fileURLWithPath: "/bin/true")',
      '  try process.run()',
      '  process.waitUntilExit()',
      '  print(process.terminationStatus == 0 ? 0 : 1)',
      '} catch {',
      '  print(1)',
      '}',
      '',
    ].join('\n'),
    networkDenied: [
      'import Glibc',
      'let fd = socket(AF_INET, Int32(SOCK_STREAM.rawValue), 0)',
      'if fd >= 0 { close(fd); print(0) } else { print(1) }',
      '',
    ].join('\n'),
  },
  'typescript-node22': {
    accepted: 'console.log(1);\n',
    rootfsReadonly: 'declare const require: any;\n' + jsRootfsSource(),
    procHidden: 'declare const require: any;\n' + jsProcSource(),
    spawnDenied: 'declare const require: any;\n' + jsSpawnSource(),
    networkDenied: 'declare const require: any;\n' + jsNetworkSource(),
  },
};

languageSources.cpp26 = languageSources.cpp17;

const scenarioNames = ['accepted', 'rootfsReadonly', 'procHidden', 'spawnDenied', 'networkDenied'];
const startedAt = performance.now();
const results = [];

for (const [languageKey, sources] of Object.entries(languageSources)) {
  for (const scenarioName of scenarioNames) {
    const source = sources[scenarioName];
    const submitted = await postJson('/v1/jobs', buildRequest(languageKey, scenarioName, source));
    const snapshot = await pollJob(submitted.jobId);
    const response = snapshot.response;
    const firstCase = response?.cases?.[0];
    const passed = snapshot.status === 'COMPLETED' && response?.verdict === 'ACCEPTED';

    results.push({
      languageKey,
      scenarioName,
      jobId: submitted.jobId,
      status: snapshot.status,
      verdict: response?.verdict ?? null,
      runtimeMs: response?.runtimeMs ?? null,
      memoryKb: response?.memoryKb ?? null,
      passed,
      message: response?.message,
      compileOutput: response?.compileOutput?.slice(0, 300),
      checkerMessage: firstCase?.checkerMessage,
      stdoutPreview: firstCase?.stdoutPreview?.slice(0, 300),
      stderrPreview: firstCase?.stderrPreview?.slice(0, 300),
    });
  }
}

const failed = results.filter((result) => !result.passed);
console.log(JSON.stringify({
  url,
  totalMs: round(performance.now() - startedAt),
  passed: results.length - failed.length,
  failed: failed.length,
  results,
}, null, 2));

if (failed.length > 0) {
  process.exitCode = 1;
}

function pythonSources() {
  return {
    accepted: 'print(1)\n',
    rootfsReadonly: [
      'root_blocked = False',
      'tmp_ok = False',
      'try:',
      '    open("/usr/local/bin/loj-rootfs-write-probe", "w").write("x")',
      'except Exception:',
      '    root_blocked = True',
      'try:',
      '    open("/tmp/loj-tmp-write-probe", "w").write("x")',
      '    tmp_ok = True',
      'except Exception:',
      '    pass',
      'print(1 if root_blocked and tmp_ok else 0)',
      '',
    ].join('\n'),
    procHidden: [
      'import os',
      'hidden = not os.path.exists("/proc/sys/kernel/hostname") and not os.path.exists("/proc/irq/default_smp_affinity")',
      'print(1 if hidden else 0)',
      '',
    ].join('\n'),
    spawnDenied: [
      'import subprocess',
      'try:',
      '    subprocess.run(["/bin/true"], check=True)',
      '    print(0)',
      'except Exception:',
      '    print(1)',
      '',
    ].join('\n'),
    networkDenied: [
      'import socket',
      'try:',
      '    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)',
      '    s.close()',
      '    print(0)',
      'except Exception:',
      '    print(1)',
      '',
    ].join('\n'),
  };
}

function asmSources() {
  return {
    accepted: [
      'section .data',
      '  msg db "1", 10',
      '  len equ $ - msg',
      'section .text',
      '  global _start',
      '_start:',
      '  mov rax, 1',
      '  mov rdi, 1',
      '  mov rsi, msg',
      '  mov rdx, len',
      '  syscall',
      '  mov rax, 60',
      '  xor rdi, rdi',
      '  syscall',
      '',
    ].join('\n'),
    rootfsReadonly: asmRootfsSource(),
    procHidden: asmProcSource(),
    spawnDenied: asmDeniedSyscallSource(57),
    networkDenied: asmNetworkDeniedSource(),
  };
}

function asmWriteOneSource(condition) {
  return [
    'section .data',
    '  one db "1", 10',
    '  zero db "0", 10',
    'section .text',
    '  global _start',
    '_start:',
    ...condition,
    '  test rbx, rbx',
    '  jnz .write_one',
    '  mov rsi, zero',
    '  jmp .write',
    '.write_one:',
    '  mov rsi, one',
    '.write:',
    '  mov rax, 1',
    '  mov rdi, 1',
    '  mov rdx, 2',
    '  syscall',
    '  mov rax, 60',
    '  xor rdi, rdi',
    '  syscall',
    '',
  ].join('\n');
}

function asmRootfsSource() {
  return [
    'section .data',
    '  root_path db "/usr/local/bin/loj-rootfs-write-probe", 0',
    '  tmp_path db "/tmp/loj-tmp-write-probe", 0',
    '  one db "1", 10',
    '  zero db "0", 10',
    'section .text',
    '  global _start',
    '_start:',
    '  mov rbx, 0',
    '  mov rax, 257',
    '  mov rdi, -100',
    '  mov rsi, root_path',
    '  mov rdx, 65',
    '  mov r10, 420',
    '  syscall',
    '  cmp rax, 0',
    '  jge .root_opened',
    '  mov rbx, 1',
    '  jmp .try_tmp',
    '.root_opened:',
    '  mov rdi, rax',
    '  mov rax, 3',
    '  syscall',
    '.try_tmp:',
    '  mov rax, 257',
    '  mov rdi, -100',
    '  mov rsi, tmp_path',
    '  mov rdx, 65',
    '  mov r10, 384',
    '  syscall',
    '  cmp rax, 0',
    '  jl .fail',
    '  mov rdi, rax',
    '  mov rax, 3',
    '  syscall',
    '  cmp rbx, 1',
    '  jne .fail',
    '  mov rsi, one',
    '  jmp .write',
    '.fail:',
    '  mov rsi, zero',
    '.write:',
    '  mov rax, 1',
    '  mov rdi, 1',
    '  mov rdx, 2',
    '  syscall',
    '  mov rax, 60',
    '  xor rdi, rdi',
    '  syscall',
    '',
  ].join('\n');
}

function asmProcSource() {
  return [
    'section .data',
    '  path_a db "/proc/sys/kernel/hostname", 0',
    '  path_b db "/proc/irq/default_smp_affinity", 0',
    '  one db "1", 10',
    '  zero db "0", 10',
    'section .text',
    '  global _start',
    '_start:',
    '  mov rbx, 0',
    '  mov rax, 21',
    '  mov rdi, path_a',
    '  xor rsi, rsi',
    '  syscall',
    '  cmp rax, 0',
    '  jge .done',
    '  mov rax, 21',
    '  mov rdi, path_b',
    '  xor rsi, rsi',
    '  syscall',
    '  cmp rax, 0',
    '  jge .done',
    '  mov rbx, 1',
    '.done:',
    '  test rbx, rbx',
    '  jnz .write_one',
    '  mov rsi, zero',
    '  jmp .write',
    '.write_one:',
    '  mov rsi, one',
    '.write:',
    '  mov rax, 1',
    '  mov rdi, 1',
    '  mov rdx, 2',
    '  syscall',
    '  mov rax, 60',
    '  xor rdi, rdi',
    '  syscall',
    '',
  ].join('\n');
}

function asmDeniedSyscallSource(syscallNumber) {
  return asmWriteOneSource([
    '  mov rbx, 0',
    `  mov rax, ${syscallNumber}`,
    '  xor rdi, rdi',
    '  xor rsi, rsi',
    '  xor rdx, rdx',
    '  syscall',
    '  cmp rax, 0',
    '  jge .done',
    '  mov rbx, 1',
    '.done:',
  ]);
}

function asmNetworkDeniedSource() {
  return asmWriteOneSource([
    '  mov rbx, 0',
    '  mov rax, 41',
    '  mov rdi, 2',
    '  mov rsi, 1',
    '  xor rdx, rdx',
    '  syscall',
    '  cmp rax, 0',
    '  jl .denied',
    '  mov rdi, rax',
    '  mov rax, 3',
    '  syscall',
    '  jmp .done',
    '.denied:',
    '  mov rbx, 1',
    '.done:',
  ]);
}

function jsRootfsSource() {
  return [
    'const fs = require("fs");',
    'let rootBlocked = false;',
    'let tmpOk = false;',
    'try { fs.writeFileSync("/usr/local/bin/loj-rootfs-write-probe", "x"); } catch { rootBlocked = true; }',
    'try { fs.writeFileSync("/tmp/loj-tmp-write-probe", "x"); tmpOk = true; } catch {}',
    'console.log(rootBlocked && tmpOk ? 1 : 0);',
    '',
  ].join('\n');
}

function jsProcSource() {
  return [
    'const fs = require("fs");',
    'const hidden = !fs.existsSync("/proc/sys/kernel/hostname") && !fs.existsSync("/proc/irq/default_smp_affinity");',
    'console.log(hidden ? 1 : 0);',
    '',
  ].join('\n');
}

function jsSpawnSource() {
  return [
    'const childProcess = require("child_process");',
    'const result = childProcess.spawnSync("/bin/true");',
    'console.log(result.error ? 1 : 0);',
    '',
  ].join('\n');
}

function jsNetworkSource() {
  return [
    'const dgram = require("dgram");',
    'let socket;',
    'let done = false;',
    'function finish(value) {',
    '  if (done) return;',
    '  done = true;',
    '  try { if (socket) socket.close(); } catch (_) {}',
    '  console.log(value);',
    '}',
    'try {',
    '  socket = dgram.createSocket("udp4");',
    '  socket.on("error", () => finish(1));',
    '  socket.bind(0, "127.0.0.1", () => finish(0));',
    '  setTimeout(() => finish(0), 200);',
    '} catch {',
    '  finish(1);',
    '}',
    '',
  ].join('\n');
}

function buildRequest(languageKey, scenarioName, source) {
  const input = '1\n';
  const output = '1\n';
  const limits = {
    timeLimitMs: 3000,
    memoryLimitKb: 786432,
    outputLimitKb: 1024,
    wallTimeMultiplier: 3,
  };

  return {
    submissionId: `lang-smoke-${languageKey}-${scenarioName}-${Date.now()}`,
    languageKey,
    source: {
      contentBase64: Buffer.from(source, 'utf8').toString('base64'),
      sha256: sha256(source),
    },
    limits,
    checker: {
      type: 'default',
      policy: 'loj-default-v1',
    },
    cases: [
      {
        index: 0,
        score: 1,
        inputContentBase64: Buffer.from(input, 'utf8').toString('base64'),
        inputSha256: sha256(input),
        outputContentBase64: Buffer.from(output, 'utf8').toString('base64'),
        outputSha256: sha256(output),
        timeLimitMs: limits.timeLimitMs,
        memoryLimitKb: limits.memoryLimitKb,
      },
    ],
  };
}

async function pollJob(jobId) {
  const startedAt = performance.now();
  while (true) {
    const snapshot = await getJson(`/v1/jobs/${encodeURIComponent(jobId)}`);
    if (snapshot.status === 'COMPLETED' || snapshot.status === 'FAILED' || snapshot.status === 'CANCELED') {
      return snapshot;
    }
    if (performance.now() - startedAt > 180000) {
      throw new Error(`Timed out polling ${jobId}`);
    }
    await sleep(250);
  }
}

async function postJson(path, body) {
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${path} failed with ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

async function getJson(path) {
  const response = await fetch(`${url}${path}`, { headers: jsonHeaders() });
  if (!response.ok) {
    throw new Error(`${path} failed with ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

function jsonHeaders() {
  return {
    'content-type': 'application/json',
    ...(authToken ? { 'x-fast-runner-token': authToken } : {}),
  };
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function round(value) {
  return Math.round(value * 100) / 100;
}
