// CPU used by each process over successive windows, as a percentage of ONE logical core.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import { WINDOWS } from "./config.js";
import { sleep } from "./rpc.js";

async function readTotals(pids, samples, seconds) {
  if (WINDOWS) {
    // One PowerShell process takes all the samples, so that its start-up is not measured each time.
    const script = `$w=[Diagnostics.Stopwatch]::StartNew(); 0..${samples} | % { if ($_) { Start-Sleep ${seconds} }
      $p = Get-Process -Id ${pids.join(",")} -ErrorAction Stop; $t = $w.ElapsedMilliseconds
      "$t " + ((${pids.join(",")} | % { $id=$_; [long]($p | ? Id -eq $id).TotalProcessorTime.TotalMilliseconds }) -join " ") }`;
    const { stdout } = await promisify(execFile)("powershell", ["-NoProfile", "-Command", script]);
    return stdout.trim().split(/\r?\n/).map((line) => line.split(" ").map(Number));
  }
  const rows = [];
  for (let i = 0; i <= samples; i += 1) {
    if (i) await sleep(seconds * 1000);
    rows.push([performance.now(), ...pids.map((pid) => {
      const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
      return (Number(fields[11]) + Number(fields[12])) * 10; // user + system, in 10 ms ticks
    })]);
  }
  return rows;
}

// Returns one list of percentages per process.
export async function sampleCpu(pids, { samples = 12, seconds = 5 } = {}) {
  const rows = await readTotals(pids, samples, seconds);
  return pids.map((_, p) => rows.slice(1).map((row, i) => (100 * (row[p + 1] - rows[i][p + 1])) / (row[0] - rows[i][0])));
}
