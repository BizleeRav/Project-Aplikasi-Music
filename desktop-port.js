const http = require('http');
const net = require('net');

const DEFAULT_PORT = 3000;
const FALLBACK_PORTS = [41300, 41301, 41302, 41303, 41304];

/**
 * Checks whether a /api/network-info JSON payload belongs to AuraSound.
 * @param {unknown} data
 * @returns {boolean}
 */
function isAuraSoundPayload(data) {
  return Boolean(
    data &&
      data.success === true &&
      (data.app === 'AuraSound' ||
        (typeof data.primaryIp === 'string' &&
          Array.isArray(data.allIps) &&
          typeof data.accessUrl === 'string' &&
          typeof data.qrCode === 'string' &&
          data.qrCode.startsWith('data:image/png;base64,')))
  );
}

/**
 * Probes a loopback host and port to determine whether AuraSound, another service, or nothing is listening.
 * @param {string} host
 * @param {number} port
 * @param {number} [timeoutMs=600]
 * @returns {Promise<'aurasound' | 'other' | 'free' | 'busy'>}
 */
function probeAuraSoundOnHost(host, port, timeoutMs = 600) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    const req = http.get({ host, port, path: '/api/network-info', agent: false }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        finish('other');
        return;
      }

      const maxBytes = 64 * 1024;
      let totalBytes = 0;
      const chunks = [];
      let exceeded = false;

      res.on('data', (chunk) => {
        if (exceeded) return;
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          exceeded = true;
          res.resume();
          finish('other');
          return;
        }
        chunks.push(chunk);
      });

      res.on('end', () => {
        if (exceeded || settled) return;
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          finish(isAuraSoundPayload(parsed) ? 'aurasound' : 'other');
        } catch (e) {
          finish('other');
        }
      });

      res.on('error', () => {
        finish('busy');
      });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy();
      finish('busy');
    });

    req.on('error', (err) => {
      if (err && (err.code === 'ECONNREFUSED' || err.code === 'EADDRNOTAVAIL' || err.code === 'EHOSTUNREACH')) {
        finish('free');
      } else {
        finish('busy');
      }
    });
  });
}

/**
 * Checks if a TCP port can be bound on the given host.
 * @param {number} port
 * @param {string} [host='0.0.0.0']
 * @returns {Promise<boolean>}
 */
function isPortBindable(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const tester = net.createServer();
    let settled = false;
    const finish = (result) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    tester.once('error', () => {
      finish(false);
    });

    tester.once('listening', () => {
      tester.close(() => finish(true));
    });

    try {
      tester.listen(port, host);
    } catch (e) {
      finish(false);
    }
  });
}

/**
 * Allocates an available ephemeral TCP port from the OS.
 * @returns {Promise<number>}
 */
function getFreeEphemeralPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '0.0.0.0', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

/**
 * Resolves the port for the desktop app: prefers defaultPort (3000), reusing an existing AuraSound
 * instance if present, and falling back to fallbackPorts (41300-41304) or an ephemeral port if occupied.
 * @param {object} [options]
 * @param {number} [options.defaultPort=3000]
 * @param {number[]} [options.fallbackPorts=[41300, 41301, 41302, 41303, 41304]]
 * @param {number} [options.timeoutMs=600]
 * @returns {Promise<{ port: number, action: 'reuse' | 'start' }>}
 */
async function resolveDesktopPort({ defaultPort = DEFAULT_PORT, fallbackPorts = FALLBACK_PORTS, timeoutMs = 600 } = {}) {
  const candidates = [defaultPort, ...fallbackPorts];

  for (const port of candidates) {
    const v4 = await probeAuraSoundOnHost('127.0.0.1', port, timeoutMs);
    if (v4 === 'aurasound') {
      return { port, action: 'reuse' };
    }
    if (v4 === 'other' || v4 === 'busy') {
      continue;
    }

    // Check IPv6 loopback too so IPv6-only dev servers (e.g. Next.js/Vite on ::1) are not mistaken for free ports
    const v6 = await probeAuraSoundOnHost('::1', port, Math.min(timeoutMs, 350));
    if (v6 === 'aurasound') {
      return { port, action: 'reuse' };
    }
    if (v6 === 'other' || v6 === 'busy') {
      continue;
    }

    if (await isPortBindable(port, '0.0.0.0')) {
      return { port, action: 'start' };
    }
  }

  return { port: await getFreeEphemeralPort(), action: 'start' };
}

module.exports = {
  DEFAULT_PORT,
  FALLBACK_PORTS,
  isAuraSoundPayload,
  probeAuraSoundOnHost,
  isPortBindable,
  getFreeEphemeralPort,
  resolveDesktopPort
};
