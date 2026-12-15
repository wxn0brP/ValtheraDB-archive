import FalconFrame from "@wxn0brp/falcon-frame";
import path from "node:path";
import { readPayload, validatePayload, writeEnvFile } from "./config";

const rootDir = path.resolve(import.meta.dir, "..");
const envPath = process.env.ENV_CONFIG_FILE
	? path.resolve(process.cwd(), process.env.ENV_CONFIG_FILE)
	: path.join(rootDir, ".env");
const port = Number(process.env.ENV_CONFIG_PORT) || 14416;
const host = "127.0.0.1";
const publicDir = path.join(import.meta.dir, "public");

const app = new FalconFrame();

app.get("/api/config", async (req, res) => {
	try {
		const payload = await readPayload(envPath);
		res.json({
			ok: true,
			payload,
		});
	} catch (error) {
		res.status(500).json({
			ok: false,
			message: `Could not read ${envPath}: ${error instanceof Error ? error.message : String(error)}`,
		});
	}
});

app.post("/api/preview", async (req, res) => {
	const result = validatePayload(req.body);
	if (result.errors.length)
		return res.status(400).json({
			ok: false,
			errors: result.errors,
		});

	res.json({
		ok: true,
		content: result.content,
	});
});

app.post("/api/config", async (req, res) => {
	const result = validatePayload(req.body);
	if (result.errors.length)
		return res.status(400).json({
			ok: false,
			errors: result.errors,
		});

	try {
		await writeEnvFile(envPath, result.content);
		const payload = await readPayload(envPath);
		res.json({
			ok: true,
			path: envPath,
			savedAt: new Date().toISOString(),
			payload,
		});
	} catch (error) {
		res.status(500).json({
			ok: false,
			message: `Could not save ${envPath}: ${error instanceof Error ? error.message : String(error)}`,
		});
	}
});

app.static(publicDir, {
	render: false,
});

app.listen(`${host}:${port}`, () => {
	console.log(`Squirrel env configurator: http://${host}:${port}`);
	console.log(`Editing: ${envPath}`);
});
