// Minimal Tor ControlPort client — just enough to authenticate via the cookie
// file and poll cumulative traffic/read + traffic/written for the "data
// contributed" stat. Not a general-purpose control library.
const net = require('net');
const fs = require('fs');
const path = require('path');

const CONTROL_PORT = 9151;

function readCookieHex(dataDirectory) {
  const cookiePath = path.join(dataDirectory, 'control_auth_cookie');
  const buf = fs.readFileSync(cookiePath);
  return buf.toString('hex');
}

function queryTraffic(dataDirectory) {
  return new Promise((resolve, reject) => {
    let cookieHex;
    try {
      cookieHex = readCookieHex(dataDirectory);
    } catch (e) {
      return reject(new Error('control cookie not ready yet'));
    }

    const socket = net.connect(CONTROL_PORT, '127.0.0.1');
    let buffer = '';
    let settled = false;

    const done = (err, val) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      err ? reject(err) : resolve(val);
    };

    const timer = setTimeout(() => done(new Error('control port timeout')), 3000);

    socket.on('error', (e) => {
      clearTimeout(timer);
      done(e);
    });

    socket.on('connect', () => {
      socket.write(`AUTHENTICATE ${cookieHex}\r\n`);
    });

    let authenticated = false;

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (!authenticated) {
        if (buffer.includes('250 OK')) {
          authenticated = true;
          buffer = '';
          socket.write('GETINFO traffic/read traffic/written\r\n');
        } else if (buffer.includes('515')) {
          clearTimeout(timer);
          done(new Error('control port auth rejected'));
        }
        return;
      }
      if (buffer.includes('250 OK')) {
        clearTimeout(timer);
        const readMatch = buffer.match(/traffic\/read=(\d+)/);
        const writtenMatch = buffer.match(/traffic\/written=(\d+)/);
        if (!readMatch || !writtenMatch) {
          return done(new Error('unexpected control port response'));
        }
        done(null, {
          read: Number(readMatch[1]),
          written: Number(writtenMatch[1]),
        });
      }
    });
  });
}

module.exports = { queryTraffic };
