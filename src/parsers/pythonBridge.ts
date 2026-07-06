import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { Product, MarketplaceKey } from '../types';

const PYTHON_PATH = 'C:\\Users\\User\\AppData\\Local\\hermes\\hermes-agent\\venv\\Scripts\\python.exe';
const PYTHON_SCRIPT = path.join(__dirname, '..', '..', 'src', 'parsers', 'python_worker.py');

interface PythonResult {
  error: string | null;
  products: Array<{
    name: string;
    price: string;
    link: string;
    marketplace: string;
    rating?: number;
  }>;
}

export async function parseWithPython(
  marketplace: MarketplaceKey,
  url: string,
  skipLinks?: string[]
): Promise<Product[]> {
  return new Promise((resolve, reject) => {
    const args = [PYTHON_SCRIPT, marketplace, url];
    if (skipLinks && skipLinks.length > 0) {
      args.push(JSON.stringify(skipLinks));
    }
    const proc = spawn(PYTHON_PATH, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    proc.stdout!.on('data', (data: Buffer) => {
      stdout += data.toString('utf-8');
    });

    proc.stderr!.on('data', (data: Buffer) => {
      stderr += data.toString('utf-8');
    });

    proc.on('close', (code) => {
      if (stderr) {
        // Filter out harmless undetected-chromedriver shutdown noise
        const skip = /OSError|WinError|Traceback|__init__\.py.*line \d+|time\.sleep|File ".*undetected|during quit/i;
        const lines = stderr.split('\n').filter(l => {
          const t = l.trim();
          return t && !skip.test(t);
        });
        if (lines.length) {
          console.error(`[python:${marketplace}] ${lines.slice(-3).join('; ')}`);
        }
      }

      try {
        const result: PythonResult = JSON.parse(stdout);

        if (result.error) {
          reject(new Error(result.error));
          return;
        }

        if (!result.products || result.products.length === 0) {
          resolve([]);
          return;
        }

        resolve(result.products.map(p => ({
          name: p.name,
          price: p.price,
          link: p.link,
          marketplace: p.marketplace,
          rating: p.rating || 0,
        })));
      } catch (e) {
        reject(new Error(`Ошибка парсинга ответа Python: ${stdout.substring(0, 200)}`));
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Python worker error: ${err.message}`));
    });
  });
}

export async function addProductWithPython(url: string): Promise<Product> {
  return new Promise((resolve, reject) => {
    const args = [PYTHON_SCRIPT, 'add_product', url];
    const proc = spawn(PYTHON_PATH, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    proc.stdout!.on('data', (data: Buffer) => {
      stdout += data.toString('utf-8');
    });

    proc.stderr!.on('data', (data: Buffer) => {
      stderr += data.toString('utf-8');
    });

    proc.on('close', () => {
      if (stderr) {
        const skip = /OSError|WinError|Traceback|__init__\.py.*line \d+|time\.sleep|File ".*undetected|during quit/i;
        const lines = stderr.split('\n').filter(l => { const t = l.trim(); return t && !skip.test(t); });
        if (lines.length) console.error(`[python:add_product] ${lines.slice(-3).join('; ')}`);
      }
      try {
        const result = JSON.parse(stdout);
        if (result.error) { reject(new Error(result.error)); return; }
        if (!result.product) { reject(new Error('No product data returned')); return; }
        resolve({
          name: result.product.name,
          price: result.product.price,
          link: result.product.link,
          marketplace: result.product.marketplace,
          rating: result.product.rating || 0,
        });
      } catch (e) {
        reject(new Error(`Ошибка ответа Python: ${stdout.substring(0, 200)}`));
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Python worker error: ${err.message}`));
    });
  });
}

export async function refreshWithPython(products: Product[]): Promise<Product[]> {
  // Write products to temp file
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-refresh-'));
  const tmpFile = path.join(tmpDir, 'products.json');
  fs.writeFileSync(tmpFile, JSON.stringify(products), 'utf-8');

  const args = [PYTHON_SCRIPT, 'refresh', tmpFile];

  return new Promise((resolve, reject) => {
    const proc = spawn(PYTHON_PATH, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    proc.stdout!.on('data', (data: Buffer) => {
      stdout += data.toString('utf-8');
    });

    proc.stderr!.on('data', (data: Buffer) => {
      stderr += data.toString('utf-8');
    });

    proc.on('close', (code) => {
      // Clean up temp files
      try { fs.rmSync(tmpDir, { recursive: true }); } catch {}

      if (stderr) {
        const skip = /OSError|WinError|Traceback|__init__\.py.*line \d+|time\.sleep|File ".*undetected|during quit/i;
        const lines = stderr.split('\n').filter(l => {
          const t = l.trim();
          return t && !skip.test(t);
        });
        if (lines.length) {
          console.error(`[python:refresh] ${lines.slice(-3).join('; ')}`);
        }
      }

      try {
        const result = JSON.parse(stdout);
        if (result.error) {
          reject(new Error(result.error));
          return;
        }
        resolve((result.products || []).map((p: any) => ({
          name: p.name,
          price: p.price,
          link: p.link,
          marketplace: p.marketplace,
          rating: p.rating || 0,
        })));
      } catch (e) {
        reject(new Error(`Ошибка ответа Python: ${stdout.substring(0, 200)}`));
      }
    });

    proc.on('error', (err) => {
      try { fs.rmSync(tmpDir, { recursive: true }); } catch {}
      reject(new Error(`Python worker error: ${err.message}`));
    });
  });
}
