document.addEventListener("alpine:init", () => {
	Alpine.data("configApp", () => ({
		loading: true,
		ready: false,
		saving: false,
		error: "",
		notice: "",
		noticeKind: "info",
		dirty: false,
		path: ".env",
		exists: false,
		sections: [],
		values: {},
		seeds: [],
		extras: [],
		revealed: {},
		fieldErrors: {},
		seedErrors: {},
		extraErrors: {},
		generalErrors: [],
		previewOpen: false,
		previewText: "",

		async init() {
			window.addEventListener("beforeunload", event => {
				if (!this.dirty) return;
				event.preventDefault();
				event.returnValue = "";
			});
			await this.load();
		},

		async load() {
			this.loading = true;
			this.ready = false;
			this.error = "";
			this.setNotice("");
			try {
				const data = await this.request("/api/config");
				this.applyPayload(data.payload);
				this.clearErrors();
				this.dirty = false;
				if (!data.payload.exists)
					this.setNotice(
						`No .env file exists at ${data.payload.path} yet. Saving creates it.`,
						"info",
					);
			} catch (error) {
				this.error = `Could not load configuration: ${error.message} Check that the configurator is still running, then retry.`;
			} finally {
				this.loading = false;
				this.ready = !this.error;
			}
		},

		applyPayload(payload) {
			this.path = payload.path;
			this.exists = payload.exists;
			this.sections = payload.sections;
			this.values = { ...payload.values };
			this.seeds = payload.seeds.map(seed => ({ ...seed }));
			this.extras = payload.extras.map(extra => ({ ...extra }));
		},

		async request(url, body) {
			const response = await fetch(url, {
				method: body ? "POST" : "GET",
				headers: body ? { "Content-Type": "application/json" } : undefined,
				body: body ? JSON.stringify(body) : undefined,
			});
			const data = await response.json().catch(() => null);
			if (!response.ok || !data?.ok) {
				const error = new Error(data?.message || `Request failed with status ${response.status}.`);
				error.data = data;
				error.status = response.status;
				throw error;
			}
			return data;
		},

		body() {
			return { values: this.values, seeds: this.seeds, extras: this.extras };
		},

		markDirty() {
			this.dirty = true;
			if (this.noticeKind === "success" || this.noticeKind === "error") this.setNotice("");
		},

		setNotice(message, kind = "info") {
			this.notice = message;
			this.noticeKind = kind;
		},

		clearErrors() {
			this.fieldErrors = {};
			this.seedErrors = {};
			this.extraErrors = {};
			this.generalErrors = [];
		},

		showErrors(errors) {
			this.clearErrors();
			for (const error of errors) {
				if (error.scope === "field" && error.key) {
					const previous = this.fieldErrors[error.key];
					this.fieldErrors[error.key] = previous ? `${previous} ${error.message}` : error.message;
				} else if (error.scope === "seed" && typeof error.index === "number") {
					const previous = this.seedErrors[error.index];
					this.seedErrors[error.index] = previous ? `${previous} ${error.message}` : error.message;
				} else if (error.scope === "extra" && typeof error.index === "number") {
					const previous = this.extraErrors[error.index];
					this.extraErrors[error.index] = previous ? `${previous} ${error.message}` : error.message;
				} else {
					this.generalErrors.push(error.message);
				}
			}
		},

		reportValidation() {
			const target =
				document.querySelector(".field.invalid input, .field.invalid select, .row-card.invalid input, .row-card.invalid textarea");
			target?.focus();
		},

		async save() {
			if (this.saving || !this.ready) return;
			this.saving = true;
			try {
				const data = await this.request("/api/config", this.body());
				this.clearErrors();
				this.applyPayload(data.payload);
				this.dirty = false;
				this.setNotice(
					`Saved ${data.path} at ${new Date(data.savedAt).toLocaleTimeString()}. Restart Squirrel to load the new environment.`,
					"success",
				);
			} catch (error) {
				if (error.data?.errors?.length) {
					this.showErrors(error.data.errors);
					this.setNotice("Fix the highlighted fields, then save again.", "error");
					this.$nextTick(() => this.reportValidation());
				} else {
					this.setNotice(`Save failed: ${error.message}`, "error");
				}
			} finally {
				this.saving = false;
			}
		},

		async preview() {
			if (this.saving || !this.ready) return;
			this.saving = true;
			try {
				const data = await this.request("/api/preview", this.body());
				this.clearErrors();
				this.previewText = data.content;
				this.previewOpen = true;
				this.$nextTick(() => {
					if (!this.$refs.previewDialog.open) this.$refs.previewDialog.showModal();
				});
			} catch (error) {
				if (error.data?.errors?.length) {
					this.showErrors(error.data.errors);
					this.setNotice("Fix the highlighted fields to preview the file.", "error");
					this.$nextTick(() => this.reportValidation());
				} else {
					this.setNotice(`Preview failed: ${error.message}`, "error");
				}
			} finally {
				this.saving = false;
			}
		},

		addSeed() {
			const used = new Set(this.seeds.map(seed => seed.key));
			let next = 1;
			let key = "";
			do key = `SQUIRREL_SEED_seed${next++}`;
			while (used.has(key));
			this.seeds.push({ key, value: "" });
			this.markDirty();
		},

		removeSeed(index) {
			this.seeds.splice(index, 1);
			this.markDirty();
		},

		addExtra() {
			this.extras.push({ key: "", value: "" });
			this.markDirty();
		},

		removeExtra(index) {
			this.extras.splice(index, 1);
			this.markDirty();
		},
	}));
});
