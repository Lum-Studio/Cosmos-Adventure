#!/usr/bin/env node
// yasser, run this via regolith run
// everyone else (eg. zakhar) run it using node build.js (or npm run build)
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { execFileSync, spawnSync } = require("node:child_process");

const ROOT = __dirname;
const CONFIG_PATH = path.join(ROOT, "config.json");

function parseArgs(argv) {
	const opts = {
		profile: "default",
		check: false,
		pack: false,
		deploy: false,
		regolith: false,
		help: false,
	};
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === "--check") opts.check = true;
		else if (a === "--pack") opts.pack = true;
		else if (a === "--deploy") opts.deploy = true;
		else if (a === "--regolith") opts.regolith = true;
		else if (a === "-h" || a === "--help") opts.help = true;
		else if (a === "--profile" && argv[i + 1]) opts.profile = argv[++i];
	}
	return opts;
}

function printHelp() {
	console.log([
		"Usage: node build.js [options]",
		"  (no flags)          run all filters from config.json against ./BP and ./RP",
		"  --check             check that generated files are up to date (exits 1 if stale)",
		"  --pack              run filters and bundle Cosmos-Adventure.mcaddon",
		"  --deploy            run filters and copy BP/RP to Minecraft development packs",
		"  --regolith          run using installed regolith cli",
		"  --profile <name>    profile name from config.json (default: default)",
	].join("\n"));
}

// flattens profile filter lists and resolves nested profile references
function collectFilters(regolithCfg, profileName, seen = new Set()) {
	if (seen.has(profileName)) {
		throw new Error(`Circular profile reference: ${profileName}`);
	}
	seen.add(profileName);
	const profile = regolithCfg.profiles?.[profileName];
	if (!profile) {
		throw new Error(`Unknown profile "${profileName}" in config.json`);
	}
	const out = [];
	for (const entry of profile.filters || []) {
		if (entry.disabled) continue;
		if (entry.profile) {
			out.push(...collectFilters(regolithCfg, entry.profile, new Set(seen)));
		} else if (entry.filter) {
			out.push(entry);
		}
	}
	return out;
}

function runFilter(entry, defs, checkMode) {
	const def = defs[entry.filter];
	if (!def) {
		throw new Error(`Filter "${entry.filter}" not found in config.json filterDefinitions`);
	}
	const extraArgs = [];
	if (entry.settings) extraArgs.push(JSON.stringify(entry.settings));
	if (Array.isArray(entry.arguments)) extraArgs.push(...entry.arguments);
	if (checkMode && !extraArgs.includes("--check")) extraArgs.push("--check");

	const env = { ...process.env, ROOT_DIR: ROOT };

	if (def.runWith === "nodejs") {
		const scriptPath = path.resolve(ROOT, def.script);
		execFileSync(process.execPath, [scriptPath, ...extraArgs], {
			cwd: ROOT,
			env,
			stdio: "inherit",
		});
		return;
	}
	if (def.runWith === "python") {
		const scriptPath = path.resolve(ROOT, def.script);
		const py = process.platform === "win32" ? "python" : "python3";
		execFileSync(py, [scriptPath, ...extraArgs], {
			cwd: ROOT,
			env,
			stdio: "inherit",
		});
		return;
	}
	if (def.runWith === "shell" && def.command) {
		const res = spawnSync(def.command, extraArgs, {
			cwd: ROOT,
			env,
			shell: true,
			stdio: "inherit",
		});
		if (res.status !== 0) process.exit(res.status || 1);
		return;
	}
	throw new Error(`Unsupported local filter runner "${def.runWith}" for "${entry.filter}"`);
}

// pure node crc32 + zip writer so --pack works on mobile without external zip binaries
const CRC_TABLE = (() => {
	const t = new Uint32Array(256);
	for (let i = 0; i < 256; i++) {
		let c = i;
		for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
		t[i] = c >>> 0;
	}
	return t;
})();

function crc32(buf) {
	let c = 0xffffffff;
	for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function walkFiles(dir, prefix) {
	const list = [];
	for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, ent.name);
		const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
		if (ent.isDirectory()) list.push(...walkFiles(full, rel));
		else list.push({ full, rel });
	}
	return list;
}

function writeMcaddon(bpDir, rpDir, outFile) {
	const files = [
		...walkFiles(bpDir, "BP"),
		...walkFiles(rpDir, "RP"),
	];
	const localParts = [];
	const centralParts = [];
	let offset = 0;

	for (const f of files) {
		const raw = fs.readFileSync(f.full);
		const deflated = zlib.deflateRawSync(raw, { level: 6 });
		const useDeflate = deflated.length < raw.length;
		const data = useDeflate ? deflated : raw;
		const method = useDeflate ? 8 : 0;
		const crc = crc32(raw);
		const nameBuf = Buffer.from(f.rel, "utf8");

		const local = Buffer.alloc(30 + nameBuf.length);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(0x0800, 6);
		local.writeUInt16LE(method, 8);
		local.writeUInt16LE(0, 10);
		local.writeUInt16LE(0, 12);
		local.writeUInt32LE(crc, 14);
		local.writeUInt32LE(data.length, 18);
		local.writeUInt32LE(raw.length, 22);
		local.writeUInt16LE(nameBuf.length, 26);
		local.writeUInt16LE(0, 28);
		nameBuf.copy(local, 30);
		localParts.push(local, data);

		const central = Buffer.alloc(46 + nameBuf.length);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4);
		central.writeUInt16LE(20, 6);
		central.writeUInt16LE(0x0800, 8);
		central.writeUInt16LE(method, 10);
		central.writeUInt16LE(0, 12);
		central.writeUInt16LE(0, 14);
		central.writeUInt32LE(crc, 16);
		central.writeUInt32LE(data.length, 20);
		central.writeUInt32LE(raw.length, 24);
		central.writeUInt16LE(nameBuf.length, 28);
		central.writeUInt16LE(0, 30);
		central.writeUInt16LE(0, 32);
		central.writeUInt16LE(0, 34);
		central.writeUInt16LE(0, 36);
		central.writeUInt32LE(0, 38);
		central.writeUInt32LE(offset, 42);
		nameBuf.copy(central, 46);
		centralParts.push(central);

		offset += local.length + data.length;
	}

	const centralDir = Buffer.concat(centralParts);
	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(0, 4);
	eocd.writeUInt16LE(0, 6);
	eocd.writeUInt16LE(files.length, 8);
	eocd.writeUInt16LE(files.length, 10);
	eocd.writeUInt32LE(centralDir.length, 12);
	eocd.writeUInt32LE(offset, 16);
	eocd.writeUInt16LE(0, 20);

	const finalBuf = Buffer.concat([...localParts, centralDir, eocd]);
	fs.writeFileSync(outFile, finalBuf);
	console.log(`Packed ${path.basename(outFile)} (${files.length} files, ${(finalBuf.length / (1024 * 1024)).toFixed(2)} MB)`);
}

// finds local minecraft com.mojang paths on windows or android termux
function findComMojangDirs() {
	const found = [];
	if (process.env.COM_MOJANG && fs.existsSync(process.env.COM_MOJANG)) {
		found.push(process.env.COM_MOJANG);
	}
	if (process.platform === "win32" && process.env.APPDATA) {
		const usersDir = path.join(process.env.APPDATA, "Minecraft Bedrock", "Users");
		if (fs.existsSync(usersDir)) {
			for (const entry of fs.readdirSync(usersDir, { withFileTypes: true })) {
				if (!entry.isDirectory()) continue;
				const cm = path.join(usersDir, entry.name, "games", "com.mojang");
				if (fs.existsSync(cm)) found.push(cm);
			}
		}
	} else {
		for (const candidate of [
			"/storage/emulated/0/Android/data/com.mojang.minecraftpe/files/games/com.mojang",
			"/sdcard/Android/data/com.mojang.minecraftpe/files/games/com.mojang",
			"/storage/emulated/0/games/com.mojang",
		]) {
			if (fs.existsSync(candidate)) found.push(candidate);
		}
	}
	return [...new Set(found)];
}

function syncDir(src, dst) {
	fs.rmSync(dst, { recursive: true, force: true });
	fs.cpSync(src, dst, { recursive: true });
}

function runWithRegolithCli(profileName) {
	const probe = spawnSync("regolith", ["--version"], { stdio: "ignore", shell: process.platform === "win32" });
	if (probe.status === 0) {
		const args = ["run"];
		if (profileName && profileName !== "default") args.push(profileName);
		const res = spawnSync("regolith", args, { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
		process.exit(res.status ?? 0);
	}
	console.error("regolith is not installed. Run `node build.js` (or `npm run build`) instead.");
	process.exit(1);
}

function main() {
	const opts = parseArgs(process.argv.slice(2));
	if (opts.help) {
		printHelp();
		return;
	}
	if (opts.regolith) {
		runWithRegolithCli(opts.profile);
		return;
	}

	const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
	const regolithCfg = cfg.regolith || {};
	const defs = regolithCfg.filterDefinitions || {};
	const filters = collectFilters(regolithCfg, opts.profile);

	for (const entry of filters) {
		runFilter(entry, defs, opts.check);
	}

	const bpDir = path.resolve(ROOT, cfg.packs?.behaviorPack || "./BP");
	const rpDir = path.resolve(ROOT, cfg.packs?.resourcePack || "./RP");

	if (opts.pack) {
		writeMcaddon(bpDir, rpDir, path.join(ROOT, "Cosmos-Adventure.mcaddon"));
	}

	if (opts.deploy) {
		const dirs = findComMojangDirs();
		if (dirs.length === 0) {
			console.error("Could not find Minecraft com.mojang folder. Set COM_MOJANG=/path/to/com.mojang or use --pack.");
			process.exit(1);
		}
		for (const cm of dirs) {
			syncDir(bpDir, path.join(cm, "development_behavior_packs", "cosmos_bp"));
			syncDir(rpDir, path.join(cm, "development_resource_packs", "cosmos_rp"));
			console.log(`Deployed to ${cm}`);
		}
	}
}

main();
