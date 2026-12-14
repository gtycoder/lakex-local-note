import { a as e } from "./icons-DK8kOgUK.js";
import { d as t, m as n } from "./tree-ops-CSxmAwry.js";
import { useMemo as r, useRef as i, useState as a } from "react";
import { jsx as o, jsxs as s } from "react/jsx-runtime";
// ../../node_modules/@xiangfa/mindmap/dist/esm/utils/import.js
function c(e) {
	return typeof e == "object" && !!e && !Array.isArray(e);
}
function l(e) {
	return !(!c(e) || typeof e.id != "string" || typeof e.text != "string" || "children" in e && e.children !== void 0 && (!Array.isArray(e.children) || !e.children.every(l)));
}
function u(e) {
	return Array.isArray(e) ? e.length > 0 && e.every(l) ? e : null : l(e) ? t(e) : null;
}
function d(e, t, r) {
	let i = e.trim();
	if (!i) return {
		ok: !1,
		reason: "empty"
	};
	if (t === "json" || t === "auto" && (i.startsWith("{") || i.startsWith("["))) try {
		let e = u(JSON.parse(i));
		return e ? {
			ok: !0,
			source: "json",
			data: e
		} : {
			ok: !1,
			reason: "invalid-data"
		};
	} catch {
		return {
			ok: !1,
			reason: "invalid-json"
		};
	}
	let a = n(i, r);
	return {
		ok: !0,
		source: "markdown",
		data: a.roots,
		direction: a.direction,
		theme: a.theme
	};
}
// ../../node_modules/@xiangfa/mindmap/dist/esm/components/MindMapImportDialog.js
var f = [
	"auto",
	"markdown",
	"json"
], p = "button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex=\"-1\"])";
function m(e, t) {
	return e === "auto" ? t.importAuto : e === "markdown" ? t.importMarkdown : t.importJSON;
}
function h({ messages: t, plugins: n, onImport: c, onClose: l }) {
	let [u, h] = a("auto"), [g, _] = a(""), [v, y] = a(null), b = i(null), x = "mindmap-import-panel", S = r(() => v ? v === "empty" ? t.importEmpty : v === "invalid-json" ? t.importInvalidJSON : t.importInvalidData : null, [v, t]);
	function C() {
		let e = d(g, u, n);
		e.ok ? c(e.data, e.source, {
			direction: e.direction,
			theme: e.theme
		}) : y(e.reason);
	}
	function w(e) {
		h(e), y(null);
	}
	function T(e) {
		let t = f.indexOf(u), n = t;
		if (e.key === "ArrowRight") n = (t + 1) % f.length;
		else if (e.key === "ArrowLeft") n = (t - 1 + f.length) % f.length;
		else if (e.key === "Home") n = 0;
		else if (e.key === "End") n = f.length - 1;
		else return;
		e.preventDefault(), w(f[n]), (e.currentTarget.parentElement?.querySelectorAll("[role=\"tab\"]"))?.[n]?.focus();
	}
	function E() {
		return Array.from(b.current?.querySelectorAll(p) ?? []).filter((e) => e.offsetParent !== null);
	}
	function D(e) {
		if (e.key === "Escape") {
			e.preventDefault(), l();
			return;
		}
		if (e.key !== "Tab") return;
		let t = E();
		if (t.length === 0) return;
		let n = t[0], r = t[t.length - 1], i = document.activeElement;
		e.shiftKey && i === n ? (e.preventDefault(), r.focus()) : !e.shiftKey && i === r && (e.preventDefault(), n.focus());
	}
	return /* @__PURE__ */ o("div", {
		className: "mindmap-dialog-backdrop",
		role: "presentation",
		onMouseDown: l,
		children: /* @__PURE__ */ s("div", {
			ref: b,
			className: "mindmap-dialog-modal mindmap-import-dialog",
			role: "dialog",
			"aria-modal": "true",
			"aria-labelledby": "mindmap-import-title",
			onMouseDown: (e) => e.stopPropagation(),
			onKeyDown: D,
			children: [
				/* @__PURE__ */ s("div", {
					className: "mindmap-dialog-header",
					children: [/* @__PURE__ */ o("h2", {
						id: "mindmap-import-title",
						className: "mindmap-dialog-title",
						children: t.import
					}), /* @__PURE__ */ o("button", {
						className: "mindmap-dialog-close",
						type: "button",
						"aria-label": t.close,
						onClick: l,
						children: /* @__PURE__ */ o(e, { size: 16 })
					})]
				}),
				/* @__PURE__ */ o("div", {
					className: "mindmap-import-segmented",
					role: "tablist",
					"aria-label": t.import,
					children: f.map((e) => {
						let n = u === e;
						return /* @__PURE__ */ o("button", {
							id: `mindmap-import-tab-${e}`,
							type: "button",
							role: "tab",
							"aria-selected": n,
							"aria-controls": x,
							tabIndex: n ? 0 : -1,
							className: n ? "is-active" : "",
							onClick: () => w(e),
							onKeyDown: T,
							children: m(e, t)
						}, e);
					})
				}),
				/* @__PURE__ */ s("div", {
					id: x,
					role: "tabpanel",
					"aria-labelledby": `mindmap-import-tab-${u}`,
					children: [/* @__PURE__ */ o("textarea", {
						className: "mindmap-import-textarea",
						value: g,
						placeholder: t.importPlaceholder,
						"aria-label": t.importPlaceholder,
						"aria-invalid": v ? !0 : void 0,
						"aria-describedby": S ? "mindmap-import-error" : void 0,
						onChange: (e) => {
							_(e.target.value), y(null);
						},
						onKeyDown: (e) => {
							(e.metaKey || e.ctrlKey) && e.key === "Enter" && (e.preventDefault(), C());
						},
						autoFocus: !0
					}), S && /* @__PURE__ */ o("div", {
						id: "mindmap-import-error",
						className: "mindmap-import-error",
						role: "alert",
						children: S
					})]
				}),
				/* @__PURE__ */ s("div", {
					className: "mindmap-dialog-actions",
					children: [/* @__PURE__ */ o("button", {
						type: "button",
						className: "mindmap-dialog-secondary",
						onClick: l,
						children: t.cancel
					}), /* @__PURE__ */ o("button", {
						type: "button",
						className: "mindmap-dialog-primary",
						onClick: C,
						children: t.importConfirm
					})]
				})
			]
		})
	});
}
export { h as MindMapImportDialog };
