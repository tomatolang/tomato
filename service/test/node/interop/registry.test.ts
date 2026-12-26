import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AppContext } from '../../../src/app';
import { hex, utf8 } from '../../../src/crypto/bytes';
import { decodeBase64, LOG_ORIGIN } from '../../../src/log/checkpoint';
import { decodeHash, emptyRoot } from '../../../src/log/merkle';
import { writeTiles } from '../../../src/log/tiles';
import { generate } from '../../../src/registry/generate';
import { encodeHead, readPublication, type Snapshot } from '../../../src/registry/publication';
import { serveIndex } from '../../../src/registry/serve';
import { registrySigner } from '../../../src/registry/sign';
import { tar } from '../../../src/registry/tree';
import { appendLog, buildLeaf } from '../../../src/translog';
import { fakeDeps } from '../../fakes/deps';
import { NodeD1 } from '../tools/d1sqlite';
import { TestIndexBucket } from '../tools/index-bucket';

const SERVICE = resolve(import.meta.dirname, '../../..');
const MIGRATIONS = join(SERVICE, 'migrations');
const NOW = 1_800_000_000;
const digest = (bytes: string | Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function command(file: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string } = {}): string {
  const result = spawnSync(file, args, { ...options, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`${file} ${args[0]} failed: ${result.stderr || result.stdout || result.error?.message}`);
  return result.stdout.trim();
}

function write(root: string, path: string, bytes: string | Uint8Array): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

function exportBucket(root: string, bucket: TestIndexBucket): void {
  for (const [key, row] of bucket.objects) {
    write(root, key, row.data);
    if (row.customMetadata?.signature) write(root, key + '.sig', row.customMetadata.signature);
    if (key.startsWith('heads/') && row.customMetadata?.checkpoint) {
      write(root, key.replace(/\.toml$/, '.checkpoint'), row.customMetadata.checkpoint);
    }
  }
}

describe('generated registry interop', () => {
  it('checks signed indexes and log proofs in Tomato and the mirror, reuses shards, and restores identical bytes', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'tomato-stage4-interop-'));
    try {
      const registry = join(scratch, 'registry');
      const project = join(scratch, 'project');
      const seed = join(scratch, 'seed');
      const home = join(scratch, 'tomato-home');
      const mirror = join(scratch, 'mirror');
      const signing = join(scratch, 'signing');
      const rotation = join(scratch, 'rotation');
      const pub = join(signing, 'signing.pub');
      const env = { ...process.env, TOMATO_HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'file' };
      const git = (where: string, ...args: string[]): string => command('git', ['-C', where, ...args], { env });
      const tomato = (...args: string[]): string => command('tomato', args, { cwd: project, env });
      const keygen = join(SERVICE, 'tools/keygen');
      command(keygen, [signing], { env });
      command(keygen, [rotation], { env });
      const testKey = readFileSync(join(signing, 'signing.pkcs8.b64'), 'utf8').trim();
      const nextTestKey = readFileSync(join(rotation, 'signing.pkcs8.b64'), 'utf8').trim();
      const keyLine = readFileSync(pub, 'utf8').trim();
      expect(command('ssh-keygen', ['-lf', pub], { env })).toContain('SHA256:');

      write(project, 'tomato.toml', '[project]\nname = "registry_interop"\nversion = "1.0.0"\ntomato = "0.51"\n');
      write(seed, 'tomato.toml', '[seed]\nname = "dave/thing"\nversion = "1.0.0"\ntomato = "0.51"\nmodules = ["thing"]\n');
      write(seed, 'src/thing.tom', 'export def value() -> int:\n    return 42\n');
      const rawHash = tomato('seed', 'hash', seed).match(/[0-9a-f]{64}/)?.[0];
      expect(rawHash).toMatch(/^[0-9a-f]{64}$/);
      git(seed, 'init', '-q');
      const insideRepo = spawnSync(keygen, [join(seed, 'signing')], { env, encoding: 'utf8' });
      expect(insideRepo.status).toBe(2);
      expect(insideRepo.stderr).toContain('outside git repositories');
      git(seed, 'add', '.');
      git(seed, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Fixture');
      const commit = git(seed, 'rev-parse', 'HEAD');
      const tree = 'git-sha1:' + git(seed, 'rev-parse', 'HEAD^{tree}');
      const hash = 'sha256:' + rawHash;

      const sql = new NodeD1(MIGRATIONS);
      const db = sql.asD1();
      await db.prepare("INSERT INTO accounts (id, username, skeleton, email, email_hash, created_at, pin) VALUES (1, 'dave', 'dave', ?, ?, ?, 'pin-1')")
        .bind('private@example.invalid', 'a'.repeat(64), NOW).run();
      await db.prepare("INSERT INTO seeds (id, owner_id, name, name_key, git_url, read_url, status, created_at, first_listed_at, health, unreachable_since) VALUES (1, 1, 'thing', 'thing', ?, 'https://fixture.example/thing.git', 'active', ?, ?, 'unreachable', ?)")
        .bind('file://' + seed, NOW, NOW, NOW).run();
      await db.prepare("INSERT INTO tags (id, seed_id, tag, version, tag_oid, commit_oid, first_seen_at, last_seen_at, state, moved_seen_at) VALUES (1, 1, 'v1.0.0', '1.0.0', ?, ?, ?, ?, 'recorded', ?)")
        .bind(commit, commit, NOW, NOW, NOW).run();
      await db.batch([
        db.prepare(`INSERT INTO versions (seed_id, version, is_pre, tag_id, commit_oid, tree_oid, content_hash, tomato_min, modules, requires, published_at, listed_at)
          VALUES (1, '1.0.0', 0, 1, ?, ?, ?, '0.51', '["thing"]', '{}', ?, ?)`).bind(commit, tree, hash, NOW, NOW),
        db.prepare('UPDATE index_state SET dirty = 1'),
      ]);
      const event = { kind: 'version', seed: 'dave/thing', version: '1.0.0', commit, tree, hash, at: NOW } as const;
      // Proof verification uses signed pins only, so these SHA-256 entries need no second checkout.
      const sha256 = { ...event, commit: digest('fixture commit'), tree: 'git-sha256:' + digest('fixture tree') };
      const versions = [event, { ...event, version: '1.0.1', hash: null },
        { ...sha256, version: '1.0.2', hash: null }, { ...sha256, version: '1.0.3' }];
      for (const [i, v] of versions.entries()) {
        if (i === 0) continue; // the original tag also has a moved date
        await db.batch([
          db.prepare(`INSERT INTO tags (id, seed_id, tag, version, tag_oid, commit_oid, first_seen_at, last_seen_at, state)
            VALUES (?, 1, ?, ?, ?, ?, ?, ?, 'recorded')`).bind(i + 1, 'v' + v.version, v.version, v.commit, v.commit, NOW, NOW),
          db.prepare(`INSERT INTO versions (seed_id, version, is_pre, tag_id, commit_oid, tree_oid, content_hash, tomato_min, modules, requires, published_at, listed_at)
            VALUES (1, ?, 0, ?, ?, ?, ?, '0.51', '["thing"]', '{}', ?, ?)`).bind(v.version, i + 1, v.commit, v.tree, v.hash, NOW, NOW),
        ]);
      }
      await appendLog(db, versions.map(event => ({ seedId: 1, event })));
      const logLines = [...versions.map(buildLeaf), ...Array.from({ length: 100 - versions.length }, (_, i) => `v1 fixture ${i}\n`)];
      for (const [index, leaf] of logLines.entries()) {
        if (index < versions.length) continue;
        const hash = digest(Buffer.concat([Buffer.of(0), Buffer.from(leaf)]));
        await db.prepare("INSERT INTO log_entries (idx, kind, seed_id, leaf, leaf_hash, at) VALUES (?, 'version', 1, ?, ?, ?)")
          .bind(index, leaf, hash, NOW).run();
      }

      const dump = join(scratch, 'fixture.sqlite');
      sql.sqlite.prepare('VACUUM INTO ?').run(dump);
      const f = fakeDeps();
      f.clock.setSeconds(NOW);
      const bucket = new TestIndexBucket();
      const keys = { INDEX_SIGNING_KEY: testKey, INDEX_SIGNING_KEY_NEXT: nextTestKey };
      const publicationEnv = { DB: db, INDEX: bucket.asR2(), ...keys };
      const pending: Promise<unknown>[] = [];
      const proofContext: AppContext = {
        env: { ...publicationEnv, IP_HMAC_KEY: 'test-only-public-ip-key-for-registry-fixture' } as AppContext['env'],
        deps: f.deps,
        executionContext: { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); } } as ExecutionContext,
      };
      const exportProof = async (path: string) => {
        const url = new URL(`https://fixture.example/index/${path}`);
        const res = await serveIndex(new Request(url, { headers: { 'cf-connecting-ip': '192.0.2.1' } }), url, proofContext);
        expect(res.status).toBe(200);
        write(registry, path, await res.text());
        await Promise.all(pending.splice(0));
      };
      expect(await generate(publicationEnv, f.deps)).toBe('published');
      const first = (await readPublication(bucket.asR2(), 'head.toml'))!;
      const restored = new NodeD1(MIGRATIONS, dump);
      const alternate = new TestIndexBucket();
      expect(await generate({ DB: restored.asD1(), INDEX: alternate.asR2(), ...keys }, f.deps)).toBe('published');
      expect([...alternate.objects].map(([path, object]) => [path, object.data, object.customMetadata]))
        .toEqual([...bucket.objects].map(([path, object]) => [path, object.data, object.customMetadata]));
      restored.sqlite.close();

      exportBucket(registry, bucket);
      const signers = join(scratch, 'allowed-signers');
      writeFileSync(signers, `tomato ${keyLine}\n`);
      const verifyArgs = ['-Y', 'verify', '-f', signers, '-I', 'tomato', '-n', 'tomato-seeds-index-v1', '-s', join(registry, 'head.toml.sig')];
      expect(execFileSync('ssh-keygen', verifyArgs, { input: first.head, encoding: 'utf8' })).toContain('Good');
      expect(spawnSync('ssh-keygen', verifyArgs, { input: 'F' + first.head.slice(1) }).status).not.toBe(0);

      const [body, signatures] = first.checkpoint.split('\n\n');
      const notes = signatures!.trimEnd().split('\n');
      expect(notes).toHaveLength(2);
      expect(body!.split('\n')).toEqual([LOG_ORIGIN, '100', Buffer.from(first.snapshot.log.root, 'hex').toString('base64')]);
      for (const [index, file] of [pub, join(rotation, 'signing.pub')].entries()) {
        const publicBlob = Buffer.from(readFileSync(file, 'utf8').split(' ')[1]!, 'base64');
        const raw = publicBlob.subarray(19);
        const publicKey = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
        const signature = decodeBase64(notes[index]!.split(' ')[2]!);
        const id = digest(Buffer.concat([Buffer.from(LOG_ORIGIN + '\n'), Buffer.of(1), raw])).slice(0, 8);
        expect(hex(signature.slice(0, 4))).toBe(id);
        expect(verify(null, Buffer.from(body + '\n'), publicKey, signature.slice(4))).toBe(true);
      }

      expect(tomato('seed', 'registry', 'add', 'test', registry, '--key', keyLine)).toContain('serial 1');
      const local = join(home, 'seeds/index/test');
      const entry = join(local, 'tree/seeds/dave/thing.toml');
      const verifyEntry = (offline: boolean) => spawnSync('tomato',
        ['seed', 'verify', 'dave/thing@1.0.0', ...(offline ? ['--offline'] : [])], { cwd: project, env, encoding: 'utf8' });
      expect(readFileSync(join(local, 'log-head'), 'utf8')).toContain('size 100\n');
      const unchecked = verifyEntry(true);
      expect(unchecked.status).toBe(3);
      expect(unchecked.stderr).toContain('not checked: no stored proof and no network');
      await exportProof('log/proof/inclusion/100/0');
      const tiles = join(registry, 'log/tile');
      renameSync(tiles, join(scratch, 'tiles'));
      expect(tomato('seed', 'verify', 'dave/thing@1.0.0')).toContain('entry 0 of 100');
      renameSync(join(scratch, 'tiles'), tiles);
      rmSync(join(registry, 'log/proof'), { recursive: true });
      rmSync(join(local, 'log-proofs'), { recursive: true });
      expect(tomato('seed', 'verify', 'dave/thing@1.0.0')).toContain('entry 0 of 100');
      expect(tomato('seed', 'verify', 'dave/thing@1.0.0', '--offline')).toContain('proof stored on this computer');
      for (const [i, v] of versions.entries()) {
        if (i === 0) continue;
        const name = 'dave/thing@' + v.version;
        expect(tomato('seed', 'verify', name)).toContain(`entry ${i} of 100`);
        expect(tomato('seed', 'verify', name, '--offline')).toContain('proof stored on this computer');
      }
      const originalEntry = readFileSync(entry, 'utf8');
      for (const [from, to, version] of [[tree, sha256.tree, '1.0.1'], [sha256.tree, tree, '1.0.2']] as const) {
        writeFileSync(entry, originalEntry.replaceAll(from, to));
        const mixed = spawnSync('tomato', ['seed', 'verify', 'dave/thing@' + version, '--offline'], { cwd: project, env, encoding: 'utf8' });
        expect(mixed.status).toBe(1);
        expect(mixed.stderr).toContain('error[E682]');
      }
      writeFileSync(entry, originalEntry.replaceAll(commit, '0'.repeat(40)));
      const edited = verifyEntry(true);
      expect(edited.status).toBe(1);
      expect(edited.stderr).toContain("is NOT in the registry's log");
      writeFileSync(entry, originalEntry);
      expect(tomato('seed', 'registry', 'update', 'test')).toContain('serial 1');
      expect(tomato('seed', 'registry', 'list')).toContain('test');
      expect(tomato('seed', 'add', 'dave/thing@1.0.0')).toMatch(/warning: .*repository/);
      expect(tomato('seed', 'info', 'dave/thing@1.0.0')).toContain('unreachable:');
      expect(tomato('seed', 'outdated')).toMatch(/warning: .*repository/);
      expect(readFileSync(join(project, 'tomato.lock'), 'utf8')).toContain(commit);
      tomato('seed', 'install');
      tomato('seed', 'verify');

      mkdirSync(mirror);
      git(mirror, 'init', '-q');
      const witness = join(scratch, 'witness-test-key');
      command('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', witness], { env });
      git(mirror, 'config', 'user.name', 'Test witness');
      git(mirror, 'config', 'user.email', 'witness@example.invalid');
      git(mirror, 'config', 'gpg.format', 'ssh');
      git(mirror, 'config', 'user.signingkey', witness);
      const mirrorTool = join(SERVICE, 'tools/mirror');
      command(mirrorTool, [registry, mirror, pub], { env });
      expect(git(mirror, 'rev-list', '--count', 'HEAD')).toBe('1');

      await db.prepare("UPDATE accounts SET pin = 'pin-2' WHERE id = 1").run();
      const nextLeaf = 'v1 fixture 99\n';
      await db.prepare("INSERT INTO log_entries (idx, kind, seed_id, leaf, leaf_hash, at) VALUES (100, 'version', 1, ?, ?, ?)")
        .bind(nextLeaf, digest(Buffer.concat([Buffer.of(0), Buffer.from(nextLeaf)])), NOW).run();
      logLines.push(nextLeaf);
      await db.prepare('UPDATE index_state SET dirty = 1').run();
      f.clock.advanceSeconds(60);
      expect(await generate(publicationEnv, f.deps)).toBe('published');
      const second = (await readPublication(bucket.asR2(), 'head.toml'))!;
      expect(second.snapshot.pieces.filter((piece, i) => piece.sha256 !== first.snapshot.pieces[i]?.sha256)).toHaveLength(1);
      exportBucket(registry, bucket);
      await exportProof('log/proof/consistency/100/101');
      renameSync(tiles, join(scratch, 'tiles'));
      const unchanged = second.snapshot.pieces.filter((piece) => first.snapshot.pieces.some((old) => old.path === piece.path));
      for (const piece of unchanged) rmSync(join(registry, piece.path), { force: true });
      const updated = tomato('seed', 'registry', 'update', 'test');
      expect(updated).toContain('serial 1 -> 2');
      expect(updated).toContain('log: 100 -> 101 entries');
      expect(updated).toContain('were not fetched again');
      expect(tomato('seed', 'verify', 'dave/thing@1.0.0', '--offline')).toContain('entry 0 of 100');
      renameSync(join(scratch, 'tiles'), tiles);
      command(mirrorTool, [registry, mirror, pub], { env });
      command(mirrorTool, [registry, mirror, pub], { env });
      expect(git(mirror, 'rev-list', '--count', 'HEAD')).toBe('2');

      const signer = await registrySigner(keys);
      const extra = tar([{ path: 'unknown.toml', content: utf8('future = true\n') }], 10_000);
      const extraHash = digest(extra);
      const extraPath = `pieces/${extraHash}.tar`;
      const snapshot: Snapshot = { ...second.snapshot, serial: 3, previous: second.hash,
        pieces: [...second.snapshot.pieces, { shard: 'ff', path: extraPath, sha256: extraHash, size: extra.length }] };
      exportBucket(registry, bucket);
      write(registry, extraPath, extra);
      const future = encodeHead(snapshot).replace('format = 1\n', 'format = 1\nfuture = 1\n');
      write(registry, 'head.toml', future);
      write(registry, 'head.toml.sig', await signer.signHead(utf8(future)));
      expect(tomato('seed', 'registry', 'update', 'test')).toContain('serial 2 -> 3');
      expect(readFileSync(join(home, 'seeds/index/test/tree/unknown.toml'), 'utf8')).toBe('future = true\n');

      // Generate correctly signed alternatives with an edited prefix or a shorter log.
      // The mirror already holds serial 2, so each candidate must fail without a third commit.
      const rewritten = [...logLines, ...Array.from({ length: 20 }, (_, i) => `v1 new ${i}\n`)];
      rewritten[60] = 'v1 fixture rewritten\n';
      const forked = [...logLines];
      forked[60] = 'v1 fixture fork\n';
      for (const [lines, error] of [
        [rewritten, 'the log does not continue'], [forked, 'two different logs of size'], [logLines.slice(0, -1), 'the log got smaller'],
      ] as const) {
        const alternateLog = await writeTiles((async function* () { yield* lines.map(utf8); })(),
          { size: 0, root: emptyRoot }, async (path, data) => write(registry, path, data));
        const bad = encodeHead({ ...second.snapshot, serial: 3, previous: second.hash, log: { origin: LOG_ORIGIN, ...alternateLog } });
        write(registry, 'head.toml', bad);
        write(registry, 'head.toml.sig', await signer.signHead(utf8(bad)));
        write(registry, 'log/checkpoint', await signer.signCheckpoint(LOG_ORIGIN, alternateLog.size, decodeHash(alternateLog.root)));
        const refused = spawnSync(mirrorTool, [registry, mirror, pub], { env, encoding: 'utf8' });
        expect(refused.status).toBe(1);
        expect(refused.stderr).toMatch(/rewritten|smaller/);
        expect(git(mirror, 'rev-list', '--count', 'HEAD')).toBe('2');
        const serial = lines.length < logLines.length ? 2 : 4;
        const candidate = bad.replace('serial = 3\n', `serial = ${serial}\n`);
        write(registry, 'head.toml', candidate);
        write(registry, 'head.toml.sig', await signer.signHead(utf8(candidate)));
        const client = spawnSync('tomato', ['seed', 'registry', 'update', 'test', '--allow-older'], { cwd: project, env, encoding: 'utf8' });
        expect(client.status).toBe(1);
        expect(client.stderr).toContain('error[E687]');
        expect(client.stderr).toContain(error);
        expect(readFileSync(join(local, 'serial'), 'utf8')).toBe('3\n');
      }
      const next = encodeHead({ ...snapshot, serial: 4 });
      for (const [head, error] of [
        [next.replace(/\[log\]\n[^\[]+/, ''), 'head has no log'],
        [next.replace(LOG_ORIGIN, 'another.example/log'), 'another log'],
      ]) {
        write(registry, 'head.toml', head!);
        write(registry, 'head.toml.sig', await signer.signHead(utf8(head!)));
        const client = spawnSync('tomato', ['seed', 'registry', 'update', 'test'], { cwd: project, env, encoding: 'utf8' });
        expect(client.status).toBe(1);
        expect(client.stderr).toContain(error);
      }
      expect(tomato('seed', 'verify', 'dave/thing@1.0.0', '--offline')).toContain('entry 0 of 100');
      expect(tomato('seed', 'registry', 'update', 'test', '--forget-log')).toContain('log: first seen, at size 101');
      expect(readFileSync(join(local, 'log-head'), 'utf8')).toContain('origin another.example/log');
      expect(verifyEntry(true).status).toBe(3);
      // The witness's SSH signature is actually present on both commits.
      expect(git(mirror, 'cat-file', 'commit', 'HEAD')).toContain('gpgsig');
      expect(git(mirror, 'cat-file', 'commit', 'HEAD^')).toContain('gpgsig');
      sql.sqlite.close();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
