const { spawn } = require('child_process');
const fs = require('fs');

let child = null;
let listeners = [];

function onLog(fn) {
  listeners.push(fn);
}

function emit(line) {
  for (const fn of listeners) fn(line);
}

function isRunning() {
  return !!child && !child.killed;
}

function start(torPath, torrcPath) {
  if (isRunning()) return;
  child = spawn(torPath, ['-f', torrcPath], { windowsHide: true });
  child.stdout.on('data', (d) => emit(d.toString()));
  child.stderr.on('data', (d) => emit(d.toString()));
  child.on('exit', (code) => {
    emit(`\n[tor process exited with code ${code}]\n`);
    child = null;
  });
}

function stop() {
  if (!isRunning()) return;
  child.kill();
  child = null;
}

module.exports = { start, stop, isRunning, onLog };
