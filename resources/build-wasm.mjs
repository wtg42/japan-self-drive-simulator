import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const target = 'wasm32-unknown-unknown';
const compiler = process.env.RUSTC || 'rustc';
const system = execFileSync(compiler, ['--print','sysroot'], {encoding:'utf8'}).trim();
const sysroot = [system, 'target/usr'].find(dir => existsSync(join(dir,'lib/rustlib',target,'lib')));
if (!sysroot) {
  throw new Error('Missing Rust wasm32-unknown-unknown target. Install matching rust-wasm on Arch or use rustup target add wasm32-unknown-unknown.');
}
mkdirSync('target', {recursive:true});
const linker = sysroot !== system
  ? ['-C','linker=wasm-ld'] : [];
execFileSync(compiler, ['--edition=2024','--target',target,'--sysroot',sysroot,
  '--crate-type=cdylib','-C','opt-level=3','-C','panic=abort','-C','strip=symbols',
  ...linker,'src/drive_wasm.rs','-o','target/drive.wasm'], {stdio:'inherit'});
