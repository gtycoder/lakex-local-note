import e from "react";
import { Drawnix as t, saveAsPng as n, saveAsSvg as r } from "lakex-drawnix";
import { BoardTransforms as i, PlaitBoard as a, PlaitElement as o, PlaitHistoryBoard as s, PlaitPointerType as c, ThemeColorMode as l, Transforms as u, WritableClipboardOperationType as d, addSelectedElement as f, clearSelectedElement as p, deleteFragment as m, deleteTemporaryElements as h, duplicateElements as g, getBoundingRectangleByElements as _, getHitElementByPoint as v, getRectangleByElements as y, getSelectedElements as b, getViewportOrigination as x, toImage as S } from "@plait/core";
import { Alignment as C, BoardCreationMode as w, StrokeStyle as T, buildText as E, getTextEditorsByElement as D, getTextManages as O, setCreationMode as k } from "@plait/common";
import { ArrowLineMarkerType as A, ArrowLineShape as j, BasicShapes as M, DrawTransforms as N, FlowchartSymbols as P, PlaitDrawElement as ee, UMLSymbols as F, createArrowLineElement as I, createDefaultGeometry as te, createGeometryElement as ne, memorizeLatestShape as re, setAutoCompleteCommitHost as ie } from "@plait/draw";
import { MindQueries as L, MindTransforms as R, PlaitMind as z, canSetAbstract as ae, createEmptyMind as oe, getDefaultFontSizeForMindElement as se, getFontSizeByMindElement as ce, getSelectedMindElements as le, getShapeByElement as ue } from "@plait/mind";
import { MarkTypes as de, PlaitMarkEditor as fe, TextTransforms as pe } from "@plait/text-plugins";
import { Fragment as B, jsx as V, jsxs as H } from "react/jsx-runtime";
import { createPortal as U } from "react-dom";
// src/cards/DrawingBoard/mindMapDecorations.ts
var me = "lakex:mind-marker-click";
function he(e, t) {
	t && (e.children.some((e) => z.isMind(e) && e.shape === "underline") ? t.dataset.rootShape = "underline" : delete t.dataset.rootShape);
}
function ge(e, t) {
	let n = a.getElementHost(e), r = !1, i = 0, o = () => {
		r || (r = !0, i = window.requestAnimationFrame(() => {
			r = !1, he(e, t);
		}));
	}, s = new MutationObserver(o);
	return s.observe(n, {
		childList: !0,
		subtree: !0
	}), o(), () => {
		s.disconnect(), i && window.cancelAnimationFrame(i);
	};
}
// src/cards/DrawingBoard/mindMapMenuModel.ts
var _e = [
	{
		key: "standard",
		zh: "思维导图",
		en: "Mind map"
	},
	{
		key: "right",
		zh: "右向逻辑图",
		en: "Right logic"
	},
	{
		key: "left",
		zh: "左向逻辑图",
		en: "Left logic"
	},
	{
		key: "upward",
		zh: "向上逻辑图",
		en: "Upward logic"
	},
	{
		key: "downward",
		zh: "向下逻辑图",
		en: "Downward logic"
	},
	{
		key: "right-top-indented",
		zh: "右上缩进",
		en: "Right top indented"
	},
	{
		key: "right-bottom-indented",
		zh: "右下缩进",
		en: "Right bottom indented"
	},
	{
		key: "left-top-indented",
		zh: "左上缩进",
		en: "Left top indented"
	},
	{
		key: "left-bottom-indented",
		zh: "左下缩进",
		en: "Left bottom indented"
	}
], ve = [{
	key: "bight",
	zh: "弯曲",
	en: "Curved"
}, {
	key: "polyline",
	zh: "折线",
	en: "Polyline"
}], ye = [{
	key: "round-rectangle",
	zh: "圆角矩形",
	en: "Rounded rectangle"
}, {
	key: "underline",
	zh: "下划线",
	en: "Underline"
}], be = [
	1,
	2,
	3,
	4,
	5,
	6,
	7
], xe = {
	1: "#e15b64",
	2: "#e8892d",
	3: "#ddb62f",
	4: "#a3a9b1",
	5: "#949ba4",
	6: "#838b95",
	7: "#707983"
}, Se = {
	1: "#df5d67",
	2: "#e8892d",
	3: "#ddb62f",
	4: "#2fa662",
	5: "#4f8dd8",
	6: "#8866c4",
	7: "#8a929c"
}, Ce = [
	"红",
	"橙",
	"黄",
	"绿",
	"蓝",
	"紫",
	"灰"
], we = [
	"未开始",
	"25%",
	"50%",
	"75%",
	"进行中",
	"快完成",
	"已完成"
], Te = [
	0,
	.2,
	.4,
	.6,
	.8,
	.95,
	1
], Ee = [
	{
		kind: "priority",
		zh: "优先级",
		en: "Priority"
	},
	{
		kind: "progress",
		zh: "进度",
		en: "Progress"
	},
	{
		kind: "flag",
		zh: "旗帜",
		en: "Flag"
	}
], W = [
	"priority",
	"progress",
	"flag"
];
function De(e) {
	return typeof e == "number" && Number.isInteger(e) && e >= 1 && e <= 7;
}
var Oe = "lakex-mind-marker:";
function ke(e, t) {
	return `${Oe}${e}:${t}`;
}
function G(e) {
	if (typeof e != "string" || !e.startsWith("lakex-mind-marker:")) return null;
	let t = e.slice(18).split(":");
	if (t.length !== 2) return null;
	let n = t[0], r = Number(t[1]);
	return !W.includes(n) || !De(r) ? null : {
		kind: n,
		value: r
	};
}
function Ae(e) {
	let t = e?.data, n = t?.mindMarkers, r = {};
	if (n && typeof n == "object") for (let e of W) {
		let t = n[e];
		De(t) && (r[e] = t);
	}
	if (Array.isArray(t?.emojis)) for (let e of t.emojis) {
		let t = G(e?.name);
		t && (r[t.kind] = t.value);
	}
	return r;
}
function je(e) {
	let t = Ae(e);
	return W.some((e) => t[e] !== void 0);
}
function Me(e, t) {
	let n = Ae(e), r = W.filter((e) => n[e] !== void 0).length;
	return r ? t ? `${r} 个` : `${r} set` : t ? "无" : "None";
}
function Ne(e, t, n) {
	if (e === "priority") return n ? `优先级 ${t}` : `Priority ${t}`;
	if (e === "progress") {
		let e = we[Math.max(0, Math.min(we.length - 1, t - 1))];
		return n ? `进度 ${e}` : `Progress ${t}`;
	}
	let r = Ce[t - 1] ?? String(t);
	return n ? `旗帜 ${r}` : `Flag ${r}`;
}
// src/cards/DrawingBoard/mindMapMarkerEmoji.ts
var Pe = "http://www.w3.org/2000/svg";
function K(e, t = {}) {
	let n = document.createElementNS(Pe, e);
	for (let [e, r] of Object.entries(t)) n.setAttribute(e, String(r));
	return n;
}
function Fe(e) {
	let t = K("g", {
		"data-mind-marker": "priority",
		"data-value": e
	});
	t.append(K("circle", {
		cx: 8,
		cy: 8,
		r: 8,
		fill: xe[e] ?? "#8a929c"
	}));
	let n = K("text", {
		x: 8,
		y: 8.2,
		"text-anchor": "middle",
		"dominant-baseline": "central",
		"font-size": 10.5,
		"font-weight": 700,
		fill: "#fff"
	});
	return n.textContent = String(e), t.append(n), t;
}
function Ie(e) {
	let t = K("g", {
		"data-mind-marker": "progress",
		"data-value": e
	});
	if (e <= 1) return t.append(K("circle", {
		cx: 8,
		cy: 8,
		r: 8,
		fill: "#989fa8"
	})), t.append(K("path", {
		d: "M8 4.6 V8 L10.6 9.6",
		fill: "none",
		stroke: "#fff",
		"stroke-width": 1.5,
		"stroke-linecap": "round",
		"stroke-linejoin": "round"
	})), t;
	if (e >= 7) return t.append(K("circle", {
		cx: 8,
		cy: 8,
		r: 8,
		fill: "#1fa55e"
	})), t.append(K("path", {
		d: "M4.6 8.3 L7.1 10.7 L11.5 5.8",
		fill: "none",
		stroke: "#fff",
		"stroke-width": 1.8,
		"stroke-linecap": "round",
		"stroke-linejoin": "round"
	})), t;
	let n = Te[e - 1] ?? .5;
	return t.append(K("circle", {
		cx: 8,
		cy: 8,
		r: 6.4,
		fill: "none",
		stroke: "#cfd5dc",
		"stroke-width": 2.4
	})), t.append(K("circle", {
		cx: 8,
		cy: 8,
		r: 6.4,
		fill: "none",
		stroke: "#1fa55e",
		"stroke-width": 2.4,
		"stroke-linecap": "round",
		pathLength: 100,
		"stroke-dasharray": `${Math.round(n * 100)} 100`,
		transform: "rotate(-90 8 8)"
	})), t;
}
function Le(e) {
	let t = K("g", {
		"data-mind-marker": "flag",
		"data-value": e
	});
	return t.append(K("circle", {
		cx: 8,
		cy: 8,
		r: 8,
		fill: Se[e] ?? "#8a929c"
	})), t.append(K("path", {
		d: "M5.1 4.2 V11.8 M5.1 4.4 C6.7 3.2 8.1 5.2 10.7 4.1 V8.2 C8.1 9.3 6.7 7.3 5.1 8.5",
		fill: "none",
		stroke: "#fff",
		"stroke-width": 1.35,
		"stroke-linecap": "round",
		"stroke-linejoin": "round"
	})), t;
}
function Re(e, t) {
	let n = K("svg", {
		viewBox: "0 0 16 16",
		width: 16,
		height: 16,
		"aria-hidden": "true",
		focusable: "false"
	});
	return n.append(e === "priority" ? Fe(t) : e === "progress" ? Ie(t) : Le(t)), n;
}
function ze(e) {
	let t = e;
	if (t.__lakexMindMarkerEmojiInstalled) return;
	let n = t.renderEmoji;
	t.__lakexMindMarkerEmojiInstalled = !0, t.renderEmoji = (t, r) => {
		let i = G(r?.emojiItem?.name);
		if (!i) {
			if (n) return n.call(e, t, r);
			throw Error("No implementation for renderEmoji method.");
		}
		let a = document.createElement("span");
		a.className = "lakex-mind-marker-emoji", a.dataset.mindMarker = i.kind, a.dataset.value = String(i.value), a.setAttribute("aria-label", Ne(i.kind, i.value, !0)), a.style.display = "inline-flex", a.style.width = `${r.fontSize}px`, a.style.height = `${r.fontSize}px`, a.style.flex = `0 0 ${r.fontSize}px`, a.append(Re(i.kind, i.value));
		let o = (e) => e.stopPropagation(), s = (t) => {
			t.preventDefault(), t.stopPropagation();
			let n = a.getBoundingClientRect();
			window.dispatchEvent(new CustomEvent(me, { detail: {
				board: e,
				element: r.element,
				kind: i.kind,
				value: i.value,
				rect: n
			} }));
		};
		return a.addEventListener("pointerdown", o, !0), a.addEventListener("click", s), t.appendChild(a), { destroy: () => {
			a.removeEventListener("pointerdown", o, !0), a.removeEventListener("click", s), a.remove();
		} };
	};
}
// src/cards/DrawingBoard/mindMapMenuActions.ts
function Be(e) {
	let t = b(e);
	if (!t.length) return null;
	let n = le(e, t);
	return n.length === t.length ? n : null;
}
function Ve(e, t) {
	let n = b(e);
	n.length === t.length && t.every((e) => n.includes(e)) || (p(e), f(e, t));
}
function He(e, t) {
	if (!t.length) return null;
	let n = t.map((t) => {
		try {
			return L.getCorrectLayoutByElement(e, t);
		} catch {
			return t.layout ?? "standard";
		}
	});
	return n.every((e) => e === n[0]) ? n[0] : null;
}
function Ue(e, t) {
	if (t.some((e) => z.isMind(e))) return _e;
	let n = null;
	try {
		for (let r of t) {
			let t = L.getAvailableSubLayoutsByElement(e, r);
			if (!t || !t.length) {
				n = null;
				break;
			}
			let i = new Set(t);
			if (n === null) n = i;
			else {
				let e = /* @__PURE__ */ new Set();
				for (let t of n) i.has(t) && e.add(t);
				n = e;
			}
		}
	} catch {
		n = null;
	}
	if (!n || !n.size) return _e;
	let r = _e.filter((e) => n.has(e.key));
	return r.length ? r : _e;
}
function We(e, t, n) {
	Ve(e, t), R.setLayout(e, n);
}
function Ge(e, t) {
	if (!t.length) return null;
	let n = t.map((t) => ue(e, t));
	return n.every((e) => e === n[0]) ? n[0] : null;
}
function Ke(e, t, n) {
	Ve(e, t), R.setShape(e, n);
}
function qe(e, t) {
	if (!t.length) return null;
	let n = t.map((e) => e.branchShape ?? "bight");
	return n.every((e) => e === n[0]) ? n[0] : null;
}
function Je(e, t, n) {
	t.length && (Ve(e, t), R.setBranchShape(e, n));
}
function Ye(e, t) {
	if (!e.length) return null;
	let n = e.map((e) => Ae(e)[t]);
	return n[0] === void 0 ? null : n.every((e) => e === n[0]) ? n[0] : null;
}
function Xe(e, t) {
	let n = Array.isArray(t) ? t.filter((e) => !G(e?.name)) : [], r = [];
	return [
		"priority",
		"progress",
		"flag"
	].forEach((t) => {
		let n = e[t];
		n !== void 0 && r.push({ name: ke(t, n) });
	}), [...n, ...r];
}
function Ze(e, t, n, r) {
	let i = t.length > 0 && t.every((e) => Ae(e)[n] === r);
	Ve(e, t);
	let o = t.map((t) => a.findPath(e, t));
	s.withNewBatch(e, () => {
		t.forEach((t, a) => {
			let s = { ...Ae(t) };
			i ? delete s[n] : s[n] = r;
			let c = { ...t.data };
			Object.keys(s).length ? c.mindMarkers = s : delete c.mindMarkers;
			let l = Xe(s, c.emojis);
			l.length ? c.emojis = l : delete c.emojis, u.setNode(e, { data: c }, o[a]);
		});
	});
}
function Qe(e, t) {
	Ve(e, t);
	let n = t.map((t) => a.findPath(e, t));
	s.withNewBatch(e, () => {
		n.forEach((n, r) => {
			let i = { ...t[r].data };
			delete i.mindMarkers;
			let a = Xe({}, i.emojis);
			a.length ? i.emojis = a : delete i.emojis, u.setNode(e, { data: i }, n);
		});
	});
}
function $e(e) {
	let t = [], n = (r) => {
		for (let i of r) {
			let r = i;
			if (r && typeof r == "object") {
				if (z.isMind(r)) {
					let n = Ae(r), i = r.data, o = (Array.isArray(i.emojis) ? i.emojis : []).some((e) => !!G(e?.name));
					Object.keys(n).length && !o && t.push({
						path: a.findPath(e, r),
						data: {
							...i,
							emojis: Xe(n, i.emojis)
						}
					});
				}
				Array.isArray(r.children) && n(r.children);
			}
		}
	};
	return n(e.children), t.length ? (s.withoutSaving(e, () => {
		t.forEach(({ path: t, data: n }) => u.setNode(e, { data: n }, t));
	}), !0) : !1;
}
function et(e) {
	return e.length > 0 && e.every((e) => ae(e));
}
function tt(e, t) {
	R.insertAbstract(e, t);
}
function nt(e) {
	try {
		return fe.getMarksByElement(e.data?.topic) ?? {};
	} catch {
		return {};
	}
}
function rt(e, t) {
	if (!e.length) return !1;
	let n = de[t];
	return e.every((e) => !!nt(e)[n]);
}
function it(e) {
	let t = [];
	for (let n of e) try {
		t.push(...D(n) ?? []);
	} catch {}
	return t;
}
function at(e, t, n) {
	Ve(e, t);
	let r = it(t);
	pe.setTextMarks(e, de[n], r.length ? r : void 0);
}
// src/cards/DrawingBoard/mindRootPaint.ts
function ot(e) {
	let t = e.applyTheme;
	e.applyTheme = (e) => {
		z.isMind(e) || t(e);
	};
}
// src/cards/DrawingBoard/LakexShapeCatalog.tsx
var q = (e, t, n) => ({
	pointer: e,
	zh: t,
	en: n
}), st = [
	{
		key: "basic",
		zh: "基础图形",
		en: "Basic",
		shapes: [
			q(M.rectangle, "矩形", "Rectangle"),
			q(M.roundRectangle, "圆角矩形", "Rounded rectangle"),
			q(M.ellipse, "圆形", "Ellipse"),
			q(M.triangle, "三角形", "Triangle"),
			q(M.diamond, "菱形", "Diamond"),
			q(M.parallelogram, "平行四边形", "Parallelogram"),
			q(M.trapezoid, "梯形", "Trapezoid"),
			q(M.cross, "十字", "Cross"),
			q(M.pentagon, "五边形", "Pentagon"),
			q(M.hexagon, "六边形", "Hexagon"),
			q(M.octagon, "八边形", "Octagon"),
			q(M.star, "星形", "Star"),
			q(M.leftArrow, "左箭头", "Left arrow"),
			q(M.rightArrow, "右箭头", "Right arrow"),
			q(M.twoWayArrow, "双向箭头", "Two-way arrow"),
			q(M.comment, "标注", "Callout"),
			q(M.roundComment, "圆角标注", "Rounded callout"),
			q(M.cloud, "云形", "Cloud")
		]
	},
	{
		key: "flowchart",
		zh: "流程图",
		en: "Flowchart",
		shapes: [
			q(P.process, "流程", "Process"),
			q(P.terminal, "开始/结束", "Start / End"),
			q(P.decision, "判断", "Decision"),
			q(P.data, "数据", "Data"),
			q(P.connector, "连接符", "Connector"),
			q(P.manualInput, "手动输入", "Manual input"),
			q(P.preparation, "准备", "Preparation"),
			q(P.predefinedProcess, "子流程", "Subprocess"),
			q(P.document, "文档", "Document"),
			q(P.multiDocument, "多文档", "Multiple documents"),
			q(P.database, "数据库", "Database"),
			q(P.internalStorage, "内部存储", "Internal storage"),
			q(P.delay, "延迟", "Delay"),
			q(P.display, "显示", "Display"),
			q(P.offPage, "页外连接", "Off-page connector"),
			q(P.noteSquare, "注释", "Note")
		]
	},
	{
		key: "smart",
		zh: "Smart",
		en: "Smart",
		shapes: [
			q(F.actor, "角色", "Actor"),
			q(F.useCase, "用例", "Use case"),
			q(F.component, "组件", "Component"),
			q(F.container, "容器", "Container"),
			q(F.note, "便签", "Note"),
			q(F.package, "包", "Package")
		]
	},
	{
		key: "uml",
		zh: "UML",
		en: "UML",
		shapes: [
			q(F.simpleClass, "简单类", "Simple class"),
			q(F.class, "类", "Class"),
			q(F.interface, "接口", "Interface"),
			q(F.object, "对象", "Object"),
			q(F.componentBox, "组件框", "Component box"),
			q(F.activityClass, "活动", "Activity"),
			q(F.branchMerge, "分支/合并", "Branch / Merge"),
			q(F.port, "端口", "Port"),
			q(F.combinedFragment, "组合片段", "Combined fragment"),
			q(F.template, "模板", "Template"),
			q(F.activation, "激活", "Activation"),
			q(F.deletion, "销毁", "Deletion")
		]
	},
	{
		key: "er",
		zh: "ER",
		en: "ER",
		shapes: [
			q(M.rectangle, "实体", "Entity"),
			q(M.roundRectangle, "弱实体", "Weak entity"),
			q(M.diamond, "关系", "Relationship"),
			q(M.ellipse, "属性", "Attribute"),
			q(M.parallelogram, "关联实体", "Associative entity"),
			q(F.class, "实体明细", "Entity details")
		]
	}
];
function ct({ pointer: e }) {
	switch (String(e)) {
		case M.rectangle: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16"
			})
		});
		case M.roundRectangle: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16",
				rx: "3"
			})
		});
		case M.ellipse: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("ellipse", {
				cx: "16",
				cy: "16",
				rx: "9",
				ry: "9"
			})
		});
		case M.triangle: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M16 8L25 24L7 24Z" })
		});
		case M.diamond: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M16 7L25 16L16 25L7 16Z" })
		});
		case M.parallelogram: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M11 9L27 9L21 23L5 23Z" })
		});
		case M.trapezoid: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M9 10L23 10L26 22L6 22Z" })
		});
		case M.cross: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M18.8 7C19.5 7 20.1 7.5 20.1 8.2V11.9H23.8C24.5 11.9 25 12.4 25 13.1V18.9C25 19.6 24.5 20.1 23.8 20.1H20.1V23.8C20.1 24.5 19.5 25 18.8 25H13.1C12.4 25 11.9 24.5 11.9 23.8V20.1H8.2C7.5 20.1 7 19.6 7 18.9V13.1C7 12.4 7.5 11.9 8.2 11.9H11.9V8.2C11.9 7.5 12.4 7 13.1 7Z" })
		});
		case M.pentagon: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M16 7L25.1 13.6L21.6 24.4H10.4L6.9 13.6Z" })
		});
		case M.hexagon: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M11 8H21L26 16L21 24H11L6 16Z" })
		});
		case M.octagon: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M11 7H21L25 11V21L21 25H11L7 21V11Z" })
		});
		case M.star: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M16 6L18.5 12.5L25.5 13L20 17.5L21.8 24.5L16 20.5L10.2 24.5L12 17.5L6.5 13L13.5 12.5Z" })
		});
		case M.leftArrow: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M7 16L16 7V12H25V20H16V25Z" })
		});
		case M.rightArrow: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M25 16L16 25V20H7V12H16V7Z" })
		});
		case M.twoWayArrow: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M7 16L13 10V14H19V10L25 16L19 22V18H13V22Z" })
		});
		case M.comment: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M6 8H26V19H14L9 24V19H6Z" })
		});
		case M.roundComment: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M6 12C6 9.8 7.8 8 10 8H22C24.2 8 26 9.8 26 12V17C26 19.2 24.2 21 22 21H14L9 25V21H10C7.8 21 6 19.2 6 17Z" })
		});
		case M.cloud: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M9 22C6.8 22 5 20.2 5 18C5 16.1 6.3 14.5 8.1 14.1C8 13.8 8 13.4 8 13C8 10.2 10.2 8 13 8C14.5 8 15.8 8.7 16.7 9.7C17.6 8.6 19 8 20.5 8C23.5 8 26 10.5 26 13.5C26 13.7 26 13.8 26 14C27.7 14.5 29 16.1 29 18C29 20.2 27.2 22 25 22Z" })
		});
		case P.process: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16"
			})
		});
		case P.terminal: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "6",
				y: "9",
				width: "20",
				height: "14",
				rx: "7"
			})
		});
		case P.decision: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M16 7L25 16L16 25L7 16Z" })
		});
		case P.data: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M11 9L27 9L21 23L5 23Z" })
		});
		case P.connector: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("circle", {
				cx: "16",
				cy: "16",
				r: "8"
			})
		});
		case P.manualInput: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M6 12L26 8L26 24H6Z" })
		});
		case P.preparation: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M10 8H22L27 16L22 24H10L5 16Z" })
		});
		case P.predefinedProcess: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("rect", {
				x: "7",
				y: "8",
				width: "18",
				height: "16"
			}), /* @__PURE__ */ V("path", { d: "M10 8V24M22 8V24" })]
		});
		case P.document: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M7 8H25V20C25 20 22 24 16 20C10 16 7 24 7 24Z" })
		});
		case P.multiDocument: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("path", { d: "M9 10H25V20C25 20 22 24 17 20V22C17 22 14 26 9 22Z" }), /* @__PURE__ */ V("path", { d: "M7 6H23V10H9V18C7 18 7 16.5 7 16.5Z" })]
		});
		case P.database: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("ellipse", {
				cx: "16",
				cy: "9",
				rx: "9",
				ry: "3.5"
			}), /* @__PURE__ */ V("path", { d: "M7 9V23C7 25 11 26.5 16 26.5S25 25 25 23V9M7 16C7 18 11 19.5 16 19.5S25 18 25 16" })]
		});
		case P.internalStorage: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("rect", {
				x: "7",
				y: "8",
				width: "18",
				height: "16"
			}), /* @__PURE__ */ V("path", { d: "M7 10H25M9 8V24" })]
		});
		case P.delay: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M6 8H21A5 8 0 0 1 21 24H6Z" })
		});
		case P.display: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M8 8H26A3 8 0 0 1 26 24H8L4 16Z" })
		});
		case P.offPage: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M7 8H25V18L16 25L7 18Z" })
		});
		case P.noteSquare: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M12 8H8V24H12" })
		});
		case F.actor: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("circle", {
				cx: "16",
				cy: "6",
				r: "3"
			}), /* @__PURE__ */ V("path", { d: "M16 9V18M9 13H23M16 18L10 27M16 18L22 27" })]
		});
		case F.useCase: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("ellipse", {
				cx: "16",
				cy: "16",
				rx: "11",
				ry: "8"
			})
		});
		case F.component: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [
				/* @__PURE__ */ V("rect", {
					x: "6",
					y: "8",
					width: "20",
					height: "16"
				}),
				/* @__PURE__ */ V("rect", {
					x: "4",
					y: "12",
					width: "5",
					height: "3",
					rx: "1"
				}),
				/* @__PURE__ */ V("rect", {
					x: "4",
					y: "18",
					width: "5",
					height: "3",
					rx: "1"
				})
			]
		});
		case F.container: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("rect", {
				x: "4",
				y: "8",
				width: "24",
				height: "16"
			}), /* @__PURE__ */ V("path", { d: "M11 8V24" })]
		});
		case F.note: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("path", { d: "M6 6H20L26 12V26H6ZM20 6V12H26" }), /* @__PURE__ */ V("path", { d: "M10 16H22M10 21H18" })]
		});
		case F.package: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M4 10H14L17 13H28V26H4ZM4 10V6H14L17 10" })
		});
		case F.simpleClass: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20"
			})
		});
		case F.class: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("rect", {
				x: "6",
				y: "5",
				width: "20",
				height: "22"
			}), /* @__PURE__ */ V("path", { d: "M6 11H26M6 18H26" })]
		});
		case F.interface: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20"
			}), /* @__PURE__ */ V("path", { d: "M6 13H26" })]
		});
		case F.object: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20"
			})
		});
		case F.componentBox: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [
				/* @__PURE__ */ V("rect", {
					x: "4",
					y: "8",
					width: "24",
					height: "16"
				}),
				/* @__PURE__ */ V("rect", {
					x: "21",
					y: "9",
					width: "6",
					height: "7"
				}),
				/* @__PURE__ */ V("rect", {
					x: "19",
					y: "10",
					width: "2",
					height: "1.5"
				}),
				/* @__PURE__ */ V("rect", {
					x: "19",
					y: "13",
					width: "2",
					height: "1.5"
				})
			]
		});
		case F.activityClass: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20"
			}), /* @__PURE__ */ V("path", { d: "M8.5 6V26M23.5 6V26" })]
		});
		case F.branchMerge: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M16 7L25 16L16 25L7 16Z" })
		});
		case F.port: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16"
			})
		});
		case F.combinedFragment: return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [
				/* @__PURE__ */ V("rect", {
					x: "6",
					y: "6",
					width: "20",
					height: "20"
				}),
				/* @__PURE__ */ V("path", { d: "M6 6L6 12L12 6Z" }),
				/* @__PURE__ */ V("path", { d: "M7 11V7H11" })
			]
		});
		case F.template: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20",
				rx: "3",
				strokeDasharray: "3 2"
			})
		});
		case F.activation: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "12",
				y: "6",
				width: "8",
				height: "20"
			})
		});
		case F.deletion: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("path", { d: "M9 9L23 23M23 9L9 23" })
		});
		default: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ V("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16"
			})
		});
	}
}
function lt({ board: t, locale: n, open: r, onClose: a }) {
	let [o, s] = e.useState("basic"), c = e.useRef(null), l = e.useRef({}), u = e.useRef(null), d = n === "zh-CN";
	return r ? /* @__PURE__ */ H("section", {
		className: "lakex-shape-catalog",
		"data-lakex-shape-catalog": !0,
		"aria-label": d ? "图形库" : "Shape library",
		children: [/* @__PURE__ */ V("div", {
			className: "lakex-shape-catalog__tabs",
			role: "tablist",
			children: st.map((e) => /* @__PURE__ */ V("button", {
				type: "button",
				role: "tab",
				"aria-selected": e.key === o,
				className: "lakex-shape-catalog__tab",
				onClick: () => {
					let t = c.current, n = l.current[e.key];
					t && n && (u.current = e.key, s(e.key), t.scrollTo({
						top: n.offsetTop,
						behavior: "smooth"
					}), window.setTimeout(() => {
						u.current = null;
					}, 400));
				},
				children: d ? e.zh : e.en
			}, e.key))
		}), /* @__PURE__ */ V("div", {
			ref: c,
			className: "lakex-shape-catalog__body",
			onScroll: (e) => {
				if (u.current) return;
				let t = e.currentTarget;
				if (t.scrollTop + t.clientHeight >= t.scrollHeight - 2) {
					s(st[st.length - 1].key);
					return;
				}
				let n = t.scrollTop + Math.min(t.clientHeight * .28, 128), r = st[0].key;
				for (let e of st) {
					let t = l.current[e.key];
					t && t.offsetTop <= n && (r = e.key);
				}
				s(r);
			},
			children: st.map((e) => /* @__PURE__ */ H("section", {
				ref: (t) => {
					l.current[e.key] = t;
				},
				className: "lakex-shape-catalog__section",
				"data-shape-category": e.key,
				"aria-labelledby": `lakex-shape-category-${e.key}`,
				children: [/* @__PURE__ */ V("div", {
					id: `lakex-shape-category-${e.key}`,
					className: "lakex-shape-catalog__title",
					children: d ? e.zh : e.en
				}), /* @__PURE__ */ V("div", {
					className: "lakex-shape-catalog__grid",
					children: e.shapes.map((e, n) => {
						let r = d ? e.zh : e.en;
						return /* @__PURE__ */ V("button", {
							type: "button",
							className: "lakex-shape-catalog__shape",
							title: r,
							"aria-label": r,
							onClick: () => {
								t && (k(t, w.drawing), i.updatePointerType(t, e.pointer), a());
							},
							children: /* @__PURE__ */ V(ct, { pointer: e.pointer })
						}, `${e.pointer}-${n}`);
					})
				})]
			}, e.key))
		})]
	}) : null;
}
// src/cards/DrawingBoard/LakexExportMenu.tsx
var ut = () => /* @__PURE__ */ V("svg", {
	viewBox: "0 0 24 24",
	"aria-hidden": "true",
	children: /* @__PURE__ */ V("path", { d: "M12 3v11m0 0 4-4m-4 4-4-4M5 16v4h14v-4" })
});
function dt({ board: t, locale: i, toolbarHost: a }) {
	let [o, s] = e.useState(!1), [c, l] = e.useState(null), u = e.useRef(null), d = e.useRef(null), f = i === "zh-CN" ? {
		export: "导出",
		svg: "导出 SVG",
		png: "导出 PNG"
	} : {
		export: "Export",
		svg: "Export SVG",
		png: "Export PNG"
	}, p = a?.closest(".lakex-drawnix-core") ?? null;
	e.useEffect(() => {
		if (!o) return;
		let e = (e) => {
			let t = e.target;
			t && (d.current?.contains(t) || u.current?.contains(t)) || s(!1);
		}, t = (e) => {
			e.key === "Escape" && s(!1);
		}, n = () => s(!1);
		return document.addEventListener("pointerdown", e, !0), document.addEventListener("keydown", t, !0), window.addEventListener("resize", n), window.addEventListener("scroll", n, !0), () => {
			document.removeEventListener("pointerdown", e, !0), document.removeEventListener("keydown", t, !0), window.removeEventListener("resize", n), window.removeEventListener("scroll", n, !0);
		};
	}, [o]), e.useLayoutEffect(() => {
		if (!o || !c) return;
		let e = d.current, t = p;
		if (!e || !t) return;
		let n = t.getBoundingClientRect(), r = e.getBoundingClientRect();
		if (r.bottom > n.bottom - 4) {
			let e = Math.max(4, n.bottom - 4 - r.height - n.top);
			e !== c.top && l({
				...c,
				top: e
			});
		}
	}, [
		o,
		c,
		p
	]);
	let m = () => {
		let e = u.current;
		if (!p || !e) return;
		let t = e.getBoundingClientRect(), n = p.getBoundingClientRect();
		l({
			left: t.right - n.left + 8,
			top: Math.max(4, t.top - n.top)
		}), s(!0);
	}, h = (e) => {
		t && (s(!1), e(t));
	};
	if (!a) return null;
	let g = /* @__PURE__ */ V("div", {
		className: "lakex-drawnix-export",
		"data-lakex-export-menu": !0,
		children: /* @__PURE__ */ V("button", {
			ref: u,
			type: "button",
			className: "lakex-drawnix-export__trigger",
			title: f.export,
			"aria-label": f.export,
			"aria-expanded": o,
			onPointerDown: (e) => e.stopPropagation(),
			onClick: () => {
				o ? s(!1) : m();
			},
			children: /* @__PURE__ */ V(ut, {})
		})
	});
	return /* @__PURE__ */ H(B, { children: [U(g, a), o && c && p ? U(/* @__PURE__ */ H("div", {
		ref: d,
		className: "lakex-drawnix-export__menu lakex-drawnix-export__menu--floating",
		role: "menu",
		style: {
			left: c.left,
			top: c.top
		},
		children: [/* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitem",
			onClick: () => h(r),
			children: f.svg
		}), /* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitem",
			onClick: () => h(n),
			children: f.png
		})]
	}), p) : null] });
}
// src/cards/DrawingBoard/LakexBoardZoomActions.tsx
function ft(e, t) {
	if (!e) return null;
	for (let n of e.querySelectorAll("input[type=\"radio\"]")) {
		let e = n.getAttribute("aria-label") ?? "";
		if (t.some((t) => e.startsWith(t))) return n;
	}
	return null;
}
function pt(e) {
	let t = e.closest("label") ?? e;
	for (let e of [
		"pointerdown",
		"pointerup",
		"mousedown",
		"mouseup",
		"click"
	]) t.dispatchEvent(new PointerEvent(e, {
		bubbles: !0,
		cancelable: !0,
		button: 0,
		pointerId: 1,
		pointerType: "mouse"
	}));
}
function mt({ board: t, isZh: n, rootRef: r }) {
	let [a, o] = e.useState(null), [s, c] = e.useState(!1);
	e.useEffect(() => {
		if (!t) return;
		let e = 0, n = !1, i = () => {
			if (n) return;
			let t = r.current?.querySelector(".zoom-toolbar .stack_horizontal") ?? null;
			o((e) => e === t ? e : t), t || (e = window.requestAnimationFrame(i));
		};
		return i(), () => {
			n = !0, window.cancelAnimationFrame(e);
		};
	}, [t, r]), e.useEffect(() => {
		if (!t || !a) return;
		let e = () => c(!!ft(r.current, ["手形工具", "Hand"])?.checked);
		e();
		let n = window.setInterval(e, 200);
		return () => window.clearInterval(n);
	}, [
		t,
		a,
		r
	]);
	let l = () => {
		let e = ft(r.current, ["手形工具", "Hand"]);
		if (e) {
			if (e.checked) {
				let e = ft(r.current, ["选择", "Selection"]);
				e && pt(e);
			} else pt(e);
			window.setTimeout(() => c(!!ft(r.current, ["手形工具", "Hand"])?.checked), 60);
		}
	};
	if (!t || !a) return null;
	let u = n ? {
		actual: "实际尺寸",
		actualTitle: "实际尺寸（100%） — Cmd+0",
		fit: "自适应",
		fitTitle: "自适应 — Cmd+Shift+=",
		hand: "手形工具 — H"
	} : {
		actual: "Actual size",
		actualTitle: "Actual size (100%) — Cmd+0",
		fit: "Fit",
		fitTitle: "Fit to canvas — Cmd+Shift+=",
		hand: "Hand — H"
	};
	return U(/* @__PURE__ */ H(B, { children: [
		/* @__PURE__ */ V("button", {
			type: "button",
			className: "tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action",
			"data-lakex-zoom-action": "hand",
			"data-active": s ? "true" : void 0,
			"aria-pressed": s,
			title: u.hand,
			"aria-label": u.hand,
			onClick: l,
			children: /* @__PURE__ */ V("div", {
				className: "tool-icon__icon",
				"aria-hidden": "true",
				children: /* @__PURE__ */ V("svg", {
					viewBox: "0 0 16 16",
					xmlns: "http://www.w3.org/2000/svg",
					children: /* @__PURE__ */ V("g", {
						stroke: "none",
						fill: "currentColor",
						children: /* @__PURE__ */ V("path", { d: "M8.44583468,0.500225887 C9.07406934,0.510185679 9.54739531,0.839591366 9.86192311,1.34305279 C9.89696656,1.39914649 9.92878401,1.45492964 9.9576026,1.50991157 L9.9576026,1.50991157 L10.0210033,1.64201027 L10.061978,1.62350755 C10.1972891,1.56834247 10.3444107,1.53218464 10.5027907,1.51755353 L10.5027907,1.51755353 L10.6649031,1.51019133 C11.4883708,1.51019133 12.0208782,1.99343346 12.3023042,2.66393278 C12.3903714,2.87392911 12.4344191,3.10047818 12.4339446,3.3257952 L12.4339446,3.3257952 L12.4360033,3.80501027 L12.5160535,3.78341501 C12.6124478,3.76124046 12.7138812,3.74739854 12.820201,3.74250274 L12.820201,3.74250274 L12.9833264,3.74194533 C13.6121166,3.7657478 14.0645887,4.0801724 14.3087062,4.56112689 C14.4521117,4.8436609 14.4987984,5.11349437 14.4999262,5.33449618 L14.4999262,5.33449618 L14.3922653,12.049414 C14.3784752,12.909177 14.0717787,13.7360948 13.5212406,14.3825228 C13.4055676,14.5183496 13.2843697,14.643961 13.1582361,14.7596335 C12.4634771,15.3967716 11.755103,15.6538706 11.1897396,15.7000055 L11.1897396,15.7000055 L7.4723083,15.6798158 C7.14276373,15.634268 6.81580098,15.5154267 6.49455235,15.3472501 C6.25643701,15.2225944 6.06881706,15.0975452 5.88705731,14.9494308 L5.88705731,14.9494308 L2.55198782,11.500873 C2.39559475,11.3769079 2.17626793,11.1748532 1.9548636,10.9139403 C1.57867502,10.4706225 1.33501976,10.0139923 1.30330257,9.52833025 C1.28093191,9.18578476 1.37200912,8.85641102 1.5826788,8.56872564 C1.82538833,8.23725279 2.12881965,8.02107162 2.47470569,7.92957033 C2.95807982,7.80169771 3.42705723,7.92468989 3.86509644,8.18731167 C4.04431391,8.29475961 4.1816109,8.40304483 4.26225571,8.47866867 L4.26225571,8.47866867 L4.61400328,8.79701027 L4.57247249,3.59275349 L4.57628524,3.46204923 C4.5897691,3.23444442 4.64087578,2.95701848 4.75937106,2.66961597 C5.01017272,2.06131302 5.49670227,1.64692543 6.21363856,1.60818786 C6.44223508,1.59583681 6.65042099,1.62176802 6.83696985,1.68057551 L6.83696985,1.68057551 L6.86400328,1.69001027 C6.88501862,1.63593052 6.90764242,1.58175442 6.9331867,1.52672633 L6.9331867,1.52672633 L7.01883595,1.35955614 C7.31549194,0.832047939 7.79476072,0.48993549 8.44583468,0.500225887 Z M8.42684173,1.70001476 C8.26825412,1.69756905 8.16339456,1.77242008 8.06478367,1.94776814 C8.03967773,1.99241107 8.01831703,2.03811495 8.00083464,2.07855067 L8.00083464,2.07855067 L7.94879157,2.2035905 L7.94354455,2.20731401 L7.943,3.161 L7.97170661,3.16123746 L7.97170661,7.60991883 L6.77170661,7.60991883 L6.771,3.338 L6.74362358,3.33880359 C6.74284189,3.29064626 6.73014163,3.20282206 6.7002616,3.11094408 L6.66446012,3.01903385 C6.58982025,2.85766739 6.49843292,2.79455071 6.27838133,2.80644008 C6.07001018,2.81769881 5.95642108,2.91444507 5.86877664,3.12702089 C5.79792279,3.29887224 5.77228127,3.48655908 5.77246879,3.58977183 L5.77246879,3.58977183 L5.83613619,11.5252021 L3.41863956,9.33477657 L3.31637296,9.25979571 L3.24805011,9.21651224 C3.06096922,9.10434987 2.89279975,9.06024641 2.78159879,9.0896637 C2.71007735,9.10858411 2.63607367,9.1613084 2.55086305,9.27768211 C2.51020424,9.33320478 2.49638061,9.38319687 2.50075171,9.4501283 C2.51206889,9.62341997 2.64503022,9.87260054 2.86983366,10.1375191 C3.03268834,10.3294345 3.19762053,10.4813781 3.35554956,10.6131022 L3.35554956,10.6131022 L6.68454317,14.0569073 C6.71106575,14.0773808 6.74806086,14.1037158 6.79369091,14.1335929 L6.79369091,14.1335929 L6.95464838,14.2315311 L7.05111031,14.2841211 C7.25978123,14.3933622 7.46253523,14.4670573 7.55685495,14.4854708 L7.55685495,14.4854708 L11.1407985,14.5022108 C11.1503576,14.5013899 11.1627905,14.4997539 11.1779002,14.4971772 L11.1779002,14.4971772 L11.2991076,14.4694224 C11.3491682,14.4557375 11.4083624,14.437284 11.4751158,14.4130563 C11.769383,14.3062543 12.066676,14.1324596 12.3471758,13.8752234 C12.4371203,13.7927386 12.5240597,13.7026333 12.607654,13.6044743 C12.9760464,13.1719172 13.183059,12.6137678 13.1924195,12.030173 L13.1924195,12.030173 L13.3000132,5.32832551 C13.2997939,5.29016685 13.2826117,5.19085946 13.2386527,5.10425262 C13.1843838,4.99733326 13.1129774,4.94771265 12.9379578,4.94108739 C12.6814739,4.93138871 12.534132,5.11189595 12.4756792,5.39480062 L12.4768718,7.52734922 L11.2768718,7.52734922 L11.276,5.688 L11.2462883,5.6883208 L11.2339541,3.32771285 C11.2341,3.2560396 11.2209054,3.18817621 11.1957482,3.12818892 C11.0820579,2.85732094 10.9199288,2.71019133 10.6649031,2.71019133 C10.456829,2.71019133 10.3197487,2.87378067 10.2524297,3.11264939 L10.2530225,7.512783 L9.05302254,7.512783 L9.053,3.288 L9.01554331,3.28724203 L8.98800328,2.29901027 L8.9629175,2.22263368 C8.94515567,2.17417174 8.92167756,2.11937748 8.8924232,2.06330056 L8.8924232,2.06330056 L8.84420197,1.9788544 C8.72758855,1.79219249 8.59915015,1.70280728 8.42684173,1.70001476 Z" })
					})
				})
			})
		}),
		/* @__PURE__ */ V("button", {
			type: "button",
			className: "tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action",
			"data-lakex-zoom-action": "actual",
			title: u.actualTitle,
			"aria-label": u.actualTitle,
			onClick: () => i.updateZoom(t, 1),
			children: /* @__PURE__ */ V("div", {
				className: "tool-icon__icon",
				"aria-hidden": "true",
				children: /* @__PURE__ */ V("svg", {
					viewBox: "0 0 16 16",
					xmlns: "http://www.w3.org/2000/svg",
					children: /* @__PURE__ */ V("text", {
						x: "8",
						y: "10.5",
						textAnchor: "middle",
						fontSize: "6.4",
						fontWeight: "650",
						fill: "currentColor",
						stroke: "none",
						children: "1:1"
					})
				})
			})
		}),
		/* @__PURE__ */ V("button", {
			type: "button",
			className: "tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action",
			"data-lakex-zoom-action": "fit",
			title: u.fitTitle,
			"aria-label": u.fitTitle,
			onClick: () => i.fitViewport(t),
			children: /* @__PURE__ */ V("div", {
				className: "tool-icon__icon",
				"aria-hidden": "true",
				children: /* @__PURE__ */ H("svg", {
					viewBox: "0 0 16 16",
					xmlns: "http://www.w3.org/2000/svg",
					fill: "none",
					stroke: "currentColor",
					strokeWidth: "1.4",
					strokeLinecap: "round",
					strokeLinejoin: "round",
					children: [/* @__PURE__ */ V("path", { d: "M2.5 5.5V2.5H5.5M10.5 2.5H13.5V5.5M13.5 10.5V13.5H10.5M5.5 13.5H2.5V10.5" }), /* @__PURE__ */ V("rect", {
						x: "5.3",
						y: "5.3",
						width: "5.4",
						height: "5.4",
						rx: "1",
						strokeWidth: "1.1"
					})]
				})
			})
		})
	] }), a);
}
// src/cards/DrawingBoard/LakexMindMapMenu.tsx
function ht({ kind: e }) {
	let t = {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.5,
		strokeLinecap: "round",
		strokeLinejoin: "round"
	}, n = /* @__PURE__ */ H(B, { children: [
		/* @__PURE__ */ V("rect", {
			x: 1.5,
			y: 8,
			width: 7,
			height: 8,
			rx: 2,
			...t
		}),
		/* @__PURE__ */ V("path", {
			d: "M8.5 12H12",
			...t
		}),
		/* @__PURE__ */ V("path", {
			d: "M12 12C15 12 15 4 18 4H22",
			...t
		}),
		/* @__PURE__ */ V("path", {
			d: "M12 12H22",
			...t
		}),
		/* @__PURE__ */ V("path", {
			d: "M12 12C15 12 15 20 18 20H22",
			...t
		})
	] });
	if (e === "standard") return /* @__PURE__ */ H("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ V("rect", {
			x: 8,
			y: 8,
			width: 8,
			height: 8,
			rx: 2,
			...t
		}), /* @__PURE__ */ V("path", {
			d: "M8 12H2M16 12H22M12 8V2M12 16V22",
			...t
		})]
	});
	if (e === "left") return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: /* @__PURE__ */ V("g", {
			transform: "translate(24 0) scale(-1 1)",
			children: n
		})
	});
	if (e === "right") return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: n
	});
	if (e === "upward" || e === "downward") return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: /* @__PURE__ */ V("g", {
			transform: e === "upward" ? "rotate(-90 12 12)" : "rotate(90 12 12)",
			children: n
		})
	});
	let r = e === "right-top-indented" || e === "left-top-indented", i = e === "left-top-indented" || e === "left-bottom-indented", a = r ? /* @__PURE__ */ H(B, { children: [/* @__PURE__ */ V("rect", {
		x: 1.5,
		y: 1.5,
		width: 8,
		height: 5,
		rx: 1.5,
		...t
	}), /* @__PURE__ */ V("path", {
		d: "M5.5 6.5V21M5.5 11H16M5.5 15H21M5.5 19H13",
		...t
	})] }) : /* @__PURE__ */ H(B, { children: [/* @__PURE__ */ V("rect", {
		x: 1.5,
		y: 17.5,
		width: 8,
		height: 5,
		rx: 1.5,
		...t
	}), /* @__PURE__ */ V("path", {
		d: "M5.5 17.5V3M5.5 13H16M5.5 9H21M5.5 5H13",
		...t
	})] });
	return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: i ? /* @__PURE__ */ V("g", {
			transform: "translate(24 0) scale(-1 1)",
			children: a
		}) : a
	});
}
function gt({ kind: e }) {
	return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.8,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: e === "bight" ? /* @__PURE__ */ H(B, { children: [
			/* @__PURE__ */ V("path", { d: "M4 12C9 12 9.2 5 20 5" }),
			/* @__PURE__ */ V("path", { d: "M4 12H20" }),
			/* @__PURE__ */ V("path", { d: "M4 12C9 12 9.2 19 20 19" })
		] }) : /* @__PURE__ */ H(B, { children: [
			/* @__PURE__ */ V("path", { d: "M10 5V19" }),
			/* @__PURE__ */ V("path", { d: "M10 5H20" }),
			/* @__PURE__ */ V("path", { d: "M4 12H20" }),
			/* @__PURE__ */ V("path", { d: "M10 19H20" })
		] })
	});
}
function _t({ kind: e }) {
	return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.5,
		strokeLinecap: "round",
		children: e === "round-rectangle" ? /* @__PURE__ */ V("rect", {
			x: 3,
			y: 7,
			width: 18,
			height: 10,
			rx: 5
		}) : /* @__PURE__ */ H(B, { children: [/* @__PURE__ */ V("text", {
			x: 12,
			y: 13,
			textAnchor: "middle",
			fontSize: 11,
			fill: "currentColor",
			stroke: "none",
			children: "A"
		}), /* @__PURE__ */ V("path", { d: "M4 18H20" })] })
	});
}
function vt({ kind: e, value: t }) {
	if (e === "priority") return /* @__PURE__ */ H("svg", {
		viewBox: "0 0 16 16",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ V("circle", {
			cx: 8,
			cy: 8,
			r: 8,
			fill: xe[t] ?? "#8a929c"
		}), /* @__PURE__ */ V("text", {
			x: 8,
			y: 8.2,
			textAnchor: "middle",
			dominantBaseline: "central",
			fontSize: 10.5,
			fontWeight: 700,
			fill: "#fff",
			children: t
		})]
	});
	if (e === "progress") {
		if (t <= 1) return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 16 16",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("circle", {
				cx: 8,
				cy: 8,
				r: 8,
				fill: "#989fa8"
			}), /* @__PURE__ */ V("path", {
				d: "M8 4.6V8L10.6 9.6",
				fill: "none",
				stroke: "#fff",
				strokeWidth: 1.5,
				strokeLinecap: "round",
				strokeLinejoin: "round"
			})]
		});
		if (t >= 7) return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 16 16",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("circle", {
				cx: 8,
				cy: 8,
				r: 8,
				fill: "#1fa55e"
			}), /* @__PURE__ */ V("path", {
				d: "M4.6 8.3L7.1 10.7L11.5 5.8",
				fill: "none",
				stroke: "#fff",
				strokeWidth: 1.8,
				strokeLinecap: "round",
				strokeLinejoin: "round"
			})]
		});
		let e = Te[t - 1] ?? .5;
		return /* @__PURE__ */ H("svg", {
			viewBox: "0 0 16 16",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ V("circle", {
				cx: 8,
				cy: 8,
				r: 6.4,
				fill: "none",
				stroke: "#cfd5dc",
				strokeWidth: 2.4
			}), /* @__PURE__ */ V("circle", {
				cx: 8,
				cy: 8,
				r: 6.4,
				fill: "none",
				stroke: "#1fa55e",
				strokeWidth: 2.4,
				strokeLinecap: "round",
				pathLength: 100,
				strokeDasharray: `${Math.round(e * 100)} 100`,
				transform: "rotate(-90 8 8)"
			})]
		});
	}
	return /* @__PURE__ */ H("svg", {
		viewBox: "0 0 16 16",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ V("circle", {
			cx: 8,
			cy: 8,
			r: 8,
			fill: Se[t] ?? "#8a929c"
		}), /* @__PURE__ */ V("path", {
			d: "M5.1 4.2V11.8M5.1 4.4C6.7 3.2 8.1 5.2 10.7 4.1V8.2C8.1 9.3 6.7 7.3 5.1 8.5",
			fill: "none",
			stroke: "#fff",
			strokeWidth: 1.35,
			strokeLinecap: "round",
			strokeLinejoin: "round"
		})]
	});
}
function yt({ board: t, elements: n, isZh: r, initialView: i = "root", onClose: a }) {
	let [o, s] = e.useState(i), c = r ? {
		back: "返回",
		mind: "思维导图",
		structure: "结构",
		branch: "分支",
		shape: "形状",
		markers: "标记",
		addAbstract: "添加概要",
		clearMarkers: "清除标记",
		current: "当前"
	} : {
		back: "Back",
		mind: "Mind map",
		structure: "Structure",
		branch: "Branch",
		shape: "Shape",
		markers: "Markers",
		addAbstract: "Add summary",
		clearMarkers: "Clear markers",
		current: "Current"
	}, l = He(t, n), u = Ue(t, n), d = qe(t, n), f = Ge(t, n), p = et(n), m = n.some((e) => je(e)), h = _e.find((e) => e.key === l), g = ve.find((e) => e.key === d), _ = ye.find((e) => e.key === f);
	return o === "layout" ? /* @__PURE__ */ H(B, { children: [/* @__PURE__ */ V("div", {
		className: "lakex-mind-menu__heading",
		children: c.structure
	}), /* @__PURE__ */ V("div", {
		className: "lakex-mind-layout-grid",
		role: "group",
		"aria-label": c.structure,
		children: u.map((e) => {
			let i = l === e.key;
			return /* @__PURE__ */ V("button", {
				type: "button",
				role: "menuitemradio",
				"aria-checked": i,
				"aria-label": r ? e.zh : e.en,
				title: r ? e.zh : e.en,
				"data-mind-layout": e.key,
				"data-active": i ? "true" : void 0,
				onClick: () => {
					We(t, n, e.key), a();
				},
				children: /* @__PURE__ */ V(ht, { kind: e.key })
			}, e.key);
		})
	})] }) : o === "branch" ? /* @__PURE__ */ H(B, { children: [/* @__PURE__ */ V("div", {
		className: "lakex-mind-menu__heading",
		children: c.branch
	}), ve.map((e) => {
		let i = d === e.key;
		return /* @__PURE__ */ H("button", {
			type: "button",
			role: "menuitemradio",
			"aria-checked": i,
			"data-mind-branch": e.key,
			"data-active": i ? "true" : void 0,
			onClick: () => {
				Je(t, n, e.key), a();
			},
			children: [/* @__PURE__ */ H("span", {
				className: "lakex-mind-menu__option",
				children: [/* @__PURE__ */ V("span", {
					className: "lakex-mind-menu__glyph",
					children: /* @__PURE__ */ V(gt, { kind: e.key })
				}), /* @__PURE__ */ V("span", { children: r ? e.zh : e.en })]
			}), i ? /* @__PURE__ */ V("kbd", { children: "✓" }) : null]
		}, e.key);
	})] }) : o === "shape" ? /* @__PURE__ */ H(B, { children: [/* @__PURE__ */ V("div", {
		className: "lakex-mind-menu__heading",
		children: c.shape
	}), ye.map((e) => {
		let i = f === e.key;
		return /* @__PURE__ */ H("button", {
			type: "button",
			role: "menuitemradio",
			"aria-checked": i,
			"data-mind-shape": e.key,
			"data-active": i ? "true" : void 0,
			onClick: () => {
				Ke(t, n, e.key), a();
			},
			children: [/* @__PURE__ */ H("span", {
				className: "lakex-mind-menu__option",
				children: [/* @__PURE__ */ V("span", {
					className: "lakex-mind-menu__glyph",
					children: /* @__PURE__ */ V(_t, { kind: e.key })
				}), /* @__PURE__ */ V("span", { children: r ? e.zh : e.en })]
			}), i ? /* @__PURE__ */ V("kbd", { children: "✓" }) : null]
		}, e.key);
	})] }) : o === "markers" ? /* @__PURE__ */ H(B, { children: [Ee.map((e) => {
		let i = r ? e.zh : e.en, o = Ye(n, e.kind);
		return /* @__PURE__ */ H("div", {
			className: "lakex-mind-marker-group",
			children: [/* @__PURE__ */ V("div", {
				className: "lakex-mind-menu__heading",
				children: i
			}), /* @__PURE__ */ V("div", {
				className: "lakex-mind-marker-grid",
				role: "group",
				"aria-label": i,
				children: be.map((i) => {
					let s = o === i;
					return /* @__PURE__ */ V("button", {
						type: "button",
						role: "menuitemcheckbox",
						"aria-checked": s,
						"aria-label": Ne(e.kind, i, r),
						title: Ne(e.kind, i, r),
						"data-mind-marker-kind": e.kind,
						"data-mind-marker-value": i,
						"data-active": s ? "true" : void 0,
						onClick: () => {
							Ze(t, n, e.kind, i), a();
						},
						children: /* @__PURE__ */ V(vt, {
							kind: e.kind,
							value: i
						})
					}, i);
				})
			})]
		}, e.kind);
	}), m ? /* @__PURE__ */ V("button", {
		type: "button",
		role: "menuitem",
		"data-mind-action": "clear-markers",
		onClick: () => {
			Qe(t, n), a();
		},
		children: /* @__PURE__ */ V("span", { children: c.clearMarkers })
	}) : null] }) : /* @__PURE__ */ H(B, { children: [
		/* @__PURE__ */ H("button", {
			type: "button",
			role: "menuitem",
			"data-mind-nav": "layout",
			onClick: () => s("layout"),
			children: [/* @__PURE__ */ V("span", { children: c.structure }), /* @__PURE__ */ H("kbd", { children: [h ? r ? h.zh : h.en : "", " ›"] })]
		}),
		/* @__PURE__ */ H("button", {
			type: "button",
			role: "menuitem",
			"data-mind-nav": "branch",
			onClick: () => s("branch"),
			children: [/* @__PURE__ */ V("span", { children: c.branch }), /* @__PURE__ */ H("kbd", { children: [g ? r ? g.zh : g.en : "", " ›"] })]
		}),
		/* @__PURE__ */ H("button", {
			type: "button",
			role: "menuitem",
			"data-mind-nav": "shape",
			onClick: () => s("shape"),
			children: [/* @__PURE__ */ V("span", { children: c.shape }), /* @__PURE__ */ H("kbd", { children: [_ ? r ? _.zh : _.en : "", " ›"] })]
		}),
		/* @__PURE__ */ H("button", {
			type: "button",
			role: "menuitem",
			"data-mind-nav": "markers",
			onClick: () => s("markers"),
			children: [/* @__PURE__ */ V("span", { children: c.markers }), /* @__PURE__ */ H("kbd", { children: [Me(n[0], r), " ›"] })]
		}),
		/* @__PURE__ */ V("div", { className: "lakex-board-context-menu__divider" }),
		/* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitem",
			"data-mind-action": "add-abstract",
			disabled: !p,
			title: p ? void 0 : r ? "请选中尚未概括的普通节点（不能是根 / 已有概要的节点）" : "Select nodes that do not already belong to a summary",
			onClick: () => {
				tt(t, n), a();
			},
			children: /* @__PURE__ */ V("span", { children: c.addAbstract })
		})
	] });
}
// src/cards/DrawingBoard/LakexMindMapFloatingToolbar.tsx
function bt() {
	return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.6,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: /* @__PURE__ */ V("path", { d: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" })
	});
}
function xt() {
	return /* @__PURE__ */ H("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.6,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: [/* @__PURE__ */ V("path", { d: "M10 4c-2.5 0-2 3-2 5 0 1.4-1 3-3 3 2 0 3 1.6 3 3 0 2-0.5 5 2 5" }), /* @__PURE__ */ V("path", { d: "M14 12h6" })]
	});
}
function St() {
	return /* @__PURE__ */ H("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.6,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: [
			/* @__PURE__ */ V("circle", {
				cx: "10.5",
				cy: "10.5",
				r: "7"
			}),
			/* @__PURE__ */ V("path", { d: "M7.4 12.4c1 1.6 2.4 2.4 4.1 2.4 1.1 0 2.1-.3 2.9-.9" }),
			/* @__PURE__ */ V("circle", {
				cx: "8.3",
				cy: "8.8",
				r: "0.8",
				fill: "currentColor",
				stroke: "none"
			}),
			/* @__PURE__ */ V("circle", {
				cx: "12.5",
				cy: "8.8",
				r: "0.8",
				fill: "currentColor",
				stroke: "none"
			}),
			/* @__PURE__ */ V("path", { d: "M19.5 15.5v6M16.5 18.5h6" })
		]
	});
}
function Ct({ board: e, elements: t, isZh: n, onRefresh: r }) {
	let i = [
		"bold",
		"italic",
		"strike",
		"underline"
	], a = {
		bold: "B",
		italic: "I",
		strike: "S",
		underline: "U"
	}, o = () => {
		window.setTimeout(r, 0), window.setTimeout(r, 60);
	};
	return /* @__PURE__ */ V("div", {
		className: "lakex-mind-textstyle",
		role: "menu",
		"aria-label": n ? "文字样式" : "Text style",
		children: /* @__PURE__ */ V("div", {
			className: "lakex-mind-textstyle__marks",
			children: i.map((r) => /* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-mind-textstyle__mark",
				"data-mind-text-mark": r,
				"data-active": rt(t, r) ? "true" : void 0,
				"aria-label": r === "bold" ? n ? "加粗" : "Bold" : r === "italic" ? n ? "斜体" : "Italic" : r === "strike" ? n ? "删除线" : "Strikethrough" : n ? "下划线" : "Underline",
				onClick: () => {
					at(e, t, r), o();
				},
				children: a[r]
			}, r))
		})
	});
}
function wt(e) {
	return (e?.querySelector(".color-select-item"))?.closest(".island.plait-board-attached") ?? null;
}
function Tt(e, t) {
	if (t.key !== "Enter" || t.isComposing || t.keyCode === 229 || !a.hasBeenTextEditing(e) || t.altKey) return !1;
	let n = (Be(e) ?? []).flatMap((e) => O(e)).find((e) => e.isEditing);
	return n ? t.metaKey || t.ctrlKey ? (t.preventDefault(), t.stopPropagation(), n.editor.insertBreak(), !0) : !t.shiftKey && (t.preventDefault(), t.stopPropagation(), n.exitCallback?.(), !0) : !1;
}
function Et(e, t) {
	let n = /* @__PURE__ */ new Map(), r = (e) => {
		for (let t of e) {
			let e = t;
			e && typeof e.id == "string" && n.set(e.id, e), Array.isArray(e?.children) && r(e.children);
		}
	};
	r(e.children ?? []);
	let i = !1, a = t.map((e) => {
		let t = n.get(e.id);
		return t && t !== e && (i = !0), t ?? e;
	});
	return {
		elements: i ? a : t,
		changed: i
	};
}
function Dt(e, t) {
	return e === t ? !0 : !e || !t || e.length !== t.length ? !1 : e.every((e, n) => e === t[n]);
}
function Ot(e) {
	try {
		let t = o.getElementG(e);
		if (t) return t;
	} catch {}
	let t = e.id;
	if (!t) return null;
	try {
		let e = typeof CSS < "u" && CSS.escape ? CSS.escape(t) : t;
		return document.querySelector(`[plait-data-id="${e}"]`);
	} catch {
		return null;
	}
}
function kt(e) {
	let t = 1e400, n = -1e400, r = 1e400, i = -1e400;
	for (let a of e) try {
		let e = Ot(a), o = (e?.querySelector?.(".plait-text-container") ?? e)?.getBoundingClientRect();
		if (!o || !o.width && !o.height) continue;
		t = Math.min(t, o.left), n = Math.max(n, o.right), r = Math.min(r, o.top), i = Math.max(i, o.bottom);
	} catch {}
	return !Number.isFinite(t) || !Number.isFinite(r) ? null : {
		cx: (t + n) / 2,
		top: r,
		bottom: i,
		left: t,
		right: n
	};
}
function At(e, t, n) {
	if (!n || a.hasBeenTextEditing(e)) return;
	let r = n.querySelector(".popup-font-size__input");
	if (!r || document.activeElement === r) return;
	let i = NaN;
	try {
		i = Number(ce(e, t[0]));
	} catch {
		return;
	}
	if (!Number.isFinite(i) || i <= 0 || Number(r.value) === i) return;
	let o = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	o && (o.call(r, String(i)), r.dispatchEvent(new Event("input", { bubbles: !0 })));
}
function jt(e, t, n) {
	let r = Math.max(8, Math.min(e.cx - t / 2, window.innerWidth - t - 8));
	return [
		{
			left: e.right + 12,
			top: e.top - 4
		},
		{
			left: e.left - t - 12,
			top: e.top - 4
		},
		{
			left: r,
			top: e.bottom + 12
		},
		{
			left: r,
			top: e.top - n - 12
		}
	].find((e) => e.left >= 8 && e.left + t <= window.innerWidth - 8 && e.top >= 8 && e.top + n <= window.innerHeight - 8) ?? null;
}
function Mt(e, t) {
	let n = t?.querySelector(".color-select-item");
	if (!n) return;
	let r = n.closest(".island.plait-board-attached")?.parentElement;
	if (!r || r.dataset.lakexSidePlaced === "1") return;
	let i = kt(e);
	if (!i) return;
	let a = r.getBoundingClientRect();
	if (!a.width || !a.height) return;
	let o = jt(i, a.width, a.height);
	o && (r.style.position = "fixed", r.style.left = "0px", r.style.top = "0px", r.style.zIndex = "1400", r.style.setProperty("transform", "none", "important"), r.style.setProperty("translate", `${o.left}px ${o.top}px`, "important"), r.dataset.lakexSidePlaced = "1");
}
function Nt(e, t, n) {
	let r = kt(n);
	if (!r) return;
	let i = e.getBoundingClientRect();
	if (!i.width) return;
	let a = e.offsetParent?.getBoundingClientRect() ?? {
		left: 0,
		top: 0
	}, o = (t ?? e.parentElement)?.getBoundingClientRect(), s = r.cx - i.width / 2;
	o && (s = Math.min(Math.max(s, o.left + 8), Math.max(o.left + 8, o.right - i.width - 8)));
	let c = r.top - i.height - 16;
	o && c < o.top + 4 && (c = r.bottom + 12), o && (c = Math.min(c, Math.max(o.top + 4, o.bottom - i.height - 4)));
	let l = `translate(${(s - a.left).toFixed(2)}px, ${(c - a.top).toFixed(2)}px)`;
	e.style.getPropertyValue("--lakex-mind-popup-transform") !== l && e.style.setProperty("--lakex-mind-popup-transform", l), e.dataset.lakexPopupPlaced = "true";
}
function Pt({ board: t, isZh: n, dark: r, rootRef: i }) {
	let [a, o] = e.useState(null), [s, c] = e.useState(null), [l, u] = e.useState(null), [d, m] = e.useState(null), [h, g] = e.useState(null), _ = e.useRef(null);
	_.current = a;
	let [v, y] = e.useState(null), b = e.useRef(null), x = e.useCallback(() => {
		if (!t) return;
		let e = Be(t);
		if (e) {
			let n = Et(t, e);
			n.changed && (p(t), f(t, n.elements), e = n.elements);
		}
		_.current = e, o(e), u((t) => t && t.length ? e : t);
	}, [t]);
	e.useEffect(() => {
		if (!t) return;
		let e = (e) => {
			let t = e.target, n = i.current;
			if (!n || !(t instanceof Element) || !n.contains(t)) return;
			let r = t?.closest?.(".popup-toolbar .property-button");
			if (!r) return;
			let a = r.getAttribute("aria-label") ?? r.getAttribute("title") ?? "";
			b.current = /字体颜色|Font Color/i.test(a) ? "font" : "other";
		};
		return document.addEventListener("pointerup", e, !0), () => document.removeEventListener("pointerup", e, !0);
	}, [t]), e.useEffect(() => {
		if (!t) return;
		let e = null, n = () => {
			let n = Be(t);
			if (n) {
				let e = Et(t, n);
				e.changed && (p(t), f(t, e.elements), n = e.elements);
			}
			Dt(n, e) || (e = n, o(n));
			let r = i.current;
			r && (n && n.length ? r.setAttribute("data-lakex-mind-context", "true") : r.removeAttribute("data-lakex-mind-context"));
			let a = r?.querySelector(".popup-toolbar .stack_horizontal") ?? null;
			if (c((e) => e === a ? e : a), n && n.length) {
				let e = a?.closest(".popup-toolbar");
				e && Nt(e, r, n), At(t, n, r);
			}
			n && n.length && Mt(n, r);
			let s = n && n.length && b.current === "font" ? wt(r) : null;
			s && (s.dataset.lakexMindTextPicker = "true", u(n)), y((e) => e === s ? e : s);
		}, r = new MutationObserver(n);
		i.current && r.observe(i.current, {
			childList: !0,
			subtree: !0
		});
		let a = window.setInterval(n, 150);
		return n(), () => {
			r.disconnect(), window.clearInterval(a);
		};
	}, [
		t,
		i,
		n
	]), e.useEffect(() => {
		let e = i.current;
		return () => {
			e?.removeAttribute("data-lakex-mind-context");
		};
	}, [i]);
	let S = e.useCallback(() => {
		m(null), u(null);
	}, []);
	if (e.useEffect(() => {
		if (!t) return;
		let e = (e) => {
			if (e.target?.closest?.(".lakex-mind-toolbar, .lakex-mind-toolbar-panel, .lakex-mind-textstyle, .lakex-mind-marker-edit, .popup-toolbar-more-options-menu")) {
				if (e.type === "pointerdown" || e.type === "mousedown") {
					let e = Be(t);
					e && e.length && u(e);
				}
				e.stopPropagation();
			}
		}, n = [
			"pointerdown",
			"pointerup",
			"mousedown",
			"mouseup"
		];
		for (let t of n) window.addEventListener(t, e, !0);
		return () => {
			for (let t of n) window.removeEventListener(t, e, !0);
		};
	}, [t]), e.useEffect(() => {
		if (!t) return;
		let e = (e) => {
			let n = e.detail;
			if (!n || n.board !== t || !n.element || !n.kind || !n.rect) return;
			let r = n.rect.left + n.rect.width / 2, i = n.rect.bottom;
			try {
				let e = Ot(n.element)?.getBoundingClientRect();
				e && (r = e.left + e.width / 2, i = e.bottom);
			} catch {}
			g({
				element: n.element,
				kind: n.kind,
				value: n.value ?? 0,
				left: Math.max(8, Math.min(r, window.innerWidth - 8)),
				top: Math.min(window.innerHeight - 64, i + 8)
			});
		};
		return window.addEventListener(me, e), () => window.removeEventListener(me, e);
	}, [t]), e.useEffect(() => {
		if (!h || !t) return;
		let e = (e) => {
			e.key === "Escape" ? g(null) : (e.key === "Delete" || e.key === "Backspace") && (e.preventDefault(), e.stopImmediatePropagation(), Ze(t, [h.element], h.kind, h.value), g(null));
		}, n = (e) => {
			e.target?.closest?.(".lakex-mind-marker-edit, .lakex-mind-marker-emoji") || g(null);
		};
		return document.addEventListener("pointerdown", n, !0), document.addEventListener("keydown", e, !0), () => {
			document.removeEventListener("pointerdown", n, !0), document.removeEventListener("keydown", e, !0);
		};
	}, [h, t]), e.useEffect(() => {
		if (!d) return;
		let e = (e) => {
			e.target?.closest?.(".lakex-mind-toolbar-panel, .lakex-mind-toolbar, [data-lakex-mind-text-picker]") || S();
		}, t = (e) => {
			e.key === "Escape" && S();
		};
		return document.addEventListener("pointerdown", e, !0), document.addEventListener("keydown", t, !0), () => {
			document.removeEventListener("pointerdown", e, !0), document.removeEventListener("keydown", t, !0);
		};
	}, [d, S]), e.useEffect(() => {
		if (!t) return;
		let e = (e) => {
			Tt(t, e);
		};
		return window.addEventListener("keydown", e, !0), () => window.removeEventListener("keydown", e, !0);
	}, [t]), !t) return null;
	let C = a && a.length ? a : null, w = l ?? C, T = (e, t) => n ? e : t, E = et(C ?? []), D = () => {
		let e = Be(t);
		e && e.length && u(e);
	}, O = (e, n) => {
		let r = Be(t) ?? _.current ?? l;
		if (!r || !r.length) return;
		i.current?.querySelector("[data-lakex-mind-text-picker]") && document.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape",
			bubbles: !0
		})), u(r);
		let a = n.currentTarget.getBoundingClientRect(), o = Math.max(8, Math.min(a.left + a.width / 2 - 104, window.innerWidth - 208 - 8)), s = Math.min(window.innerHeight - 320, a.bottom + 6);
		if (e === "markers") {
			let e = kt(r), t = e ? jt(e, 208, 132) : null;
			t && (o = t.left, s = t.top);
		}
		m({
			view: e,
			left: o,
			top: s
		});
	}, k = C ? He(t, C) : null, A = C ? qe(t, C) : null, j = C ? Ge(t, C) : null, M = C && s ? U(/* @__PURE__ */ H("div", {
		className: "lakex-mind-toolbar",
		"data-lakex-mind-toolbar": "true",
		"data-theme": r ? "dark" : "light",
		role: "toolbar",
		"aria-label": T("思维导图工具条", "Mind map toolbar"),
		onContextMenu: (e) => {
			e.preventDefault(), e.stopPropagation();
		},
		children: [
			/* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "layout",
				"data-tooltip": T("结构", "Structure"),
				"aria-label": T("结构", "Structure"),
				onPointerDown: D,
				onClick: (e) => O("layout", e),
				children: /* @__PURE__ */ V(ht, { kind: k ?? "standard" })
			}),
			/* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "branch",
				"data-tooltip": T("分支", "Branch"),
				"aria-label": T("分支", "Branch"),
				onPointerDown: D,
				onClick: (e) => O("branch", e),
				children: /* @__PURE__ */ V(gt, { kind: A ?? "bight" })
			}),
			/* @__PURE__ */ V("span", {
				className: "lakex-mind-toolbar__sep",
				"aria-hidden": "true"
			}),
			/* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "shape",
				"data-tooltip": T("节点形状", "Node shape"),
				"aria-label": T("节点形状", "Node shape"),
				onPointerDown: D,
				onClick: (e) => O("shape", e),
				children: /* @__PURE__ */ V(_t, { kind: j ?? "round-rectangle" })
			}),
			/* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "markers",
				"data-tooltip": T("添加标记", "Add marker"),
				"aria-label": T("添加标记", "Add marker"),
				onPointerDown: D,
				onClick: (e) => O("markers", e),
				children: /* @__PURE__ */ V(St, {})
			}),
			E && /* @__PURE__ */ H(B, { children: [/* @__PURE__ */ V("span", {
				className: "lakex-mind-toolbar__sep",
				"aria-hidden": "true"
			}), /* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "abstract",
				"data-tooltip": T("添加概要", "Add summary"),
				"aria-label": T("添加概要", "Add summary"),
				onPointerDown: D,
				onClick: () => {
					w && et(w) && (tt(t, w), S(), x());
				},
				children: /* @__PURE__ */ V(xt, {})
			})] })
		]
	}), s) : null, N = h && t ? U(/* @__PURE__ */ H("div", {
		className: "lakex-mind-marker-edit",
		"data-mind-marker-edit": "true",
		"data-theme": r ? "dark" : "light",
		role: "menu",
		"aria-label": T("更换标记", "Change marker"),
		style: {
			left: h.left,
			top: h.top,
			transform: "translateX(-50%)"
		},
		onContextMenu: (e) => {
			e.preventDefault(), e.stopPropagation();
		},
		children: [
			be.map((e) => {
				let r = e === h.value;
				return /* @__PURE__ */ V("button", {
					type: "button",
					className: "lakex-mind-marker-edit__choice",
					role: "menuitemradio",
					"aria-checked": r,
					"aria-label": Ne(h.kind, e, n),
					title: Ne(h.kind, e, n),
					"data-mind-marker-edit-value": e,
					"data-active": r ? "true" : void 0,
					onClick: () => {
						e !== h.value && Ze(t, [h.element], h.kind, e), g(null);
					},
					children: /* @__PURE__ */ V(vt, {
						kind: h.kind,
						value: e
					})
				}, e);
			}),
			/* @__PURE__ */ V("span", {
				className: "lakex-mind-marker-edit__divider",
				"aria-hidden": "true"
			}),
			/* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-mind-marker-edit__delete",
				"data-mind-marker-edit-delete": "true",
				"aria-label": T("删除标记", "Delete marker"),
				title: T("删除标记", "Delete marker"),
				onClick: () => {
					Ze(t, [h.element], h.kind, h.value), g(null);
				},
				children: /* @__PURE__ */ V(bt, {})
			})
		]
	}), document.body) : null, P = d && w ? U(/* @__PURE__ */ V("div", {
		className: "lakex-board-context-menu lakex-board-context-menu--mind lakex-mind-toolbar-panel",
		role: "menu",
		"aria-label": T("思维导图", "Mind map"),
		"data-theme": r ? "dark" : "light",
		style: {
			left: d.left,
			top: d.top
		},
		"data-panel-view": d.view,
		onContextMenu: (e) => {
			e.preventDefault(), e.stopPropagation();
		},
		children: /* @__PURE__ */ V(yt, {
			board: t,
			elements: w,
			isZh: n,
			initialView: d.view,
			onClose: S
		}, d.view)
	}), document.body) : null, ee = v && w ? U(/* @__PURE__ */ V(Ct, {
		board: t,
		elements: w,
		isZh: n,
		onRefresh: x
	}), v) : null;
	return /* @__PURE__ */ H(B, { children: [
		M,
		P,
		ee,
		N
	] });
}
// src/cards/DrawingBoard/materialTemplates.ts
var Ft = {
	blue: {
		fill: "#E8F1FF",
		stroke: "#5B8FF9"
	},
	indigo: {
		fill: "#EEF0FF",
		stroke: "#6C7BD9"
	},
	green: {
		fill: "#EAF8F0",
		stroke: "#5BB98C"
	},
	yellow: {
		fill: "#FFF6D9",
		stroke: "#D9A441"
	},
	orange: {
		fill: "#FFF0E6",
		stroke: "#E58B50"
	},
	purple: {
		fill: "#F3EBFF",
		stroke: "#9B71D1"
	},
	cyan: {
		fill: "#E7F8F7",
		stroke: "#4FB6B2"
	},
	gray: {
		fill: "#F3F4F6",
		stroke: "#8B95A5"
	}
}, J = (e, t, n, r, i, a, o = "blue", s = "13") => ne(e, [[t, n], [t + r, n + i]], a, {
	fill: Ft[o].fill,
	strokeColor: Ft[o].stroke,
	strokeWidth: 1.5
}, {
	"font-size": s,
	color: "#273142"
}), Y = (e, t, n = "#697586", r = A.arrow) => I(j.straight, [e, t], { marker: A.none }, { marker: r }, void 0, {
	strokeColor: n,
	strokeWidth: 1.5
}), It = (e, t, n, r) => ne(M.text, [[e, t], [e + n, t + 26]], r, void 0, {
	"font-size": "14",
	color: "#273142"
}), X = (e, t, n) => e === "zh-CN" ? t : n, Lt = [
	{
		id: "product-milestones",
		categories: ["product"],
		zh: "产品里程碑",
		en: "Product milestones",
		sourceId: 18061212,
		docletId: 48173073,
		descriptionZh: "用于跟踪产品或项目开发的关键里程碑。",
		descriptionEn: "Track key milestones in product or project development.",
		usageCount: 23293,
		cover: "https://mdn.alipayobjects.com/huamei_0prmtq/afts/img/A*KA8xSYmgiYgAAAAAAAAAAAAADvuFAQ/original",
		build: (e) => {
			let t = [
				X(e, "需求调研", "Research"),
				X(e, "方案设计", "Design"),
				X(e, "灰度发布", "Beta"),
				X(e, "正式发布", "Launch")
			], n = [
				"blue",
				"purple",
				"orange",
				"green"
			], r = [It(-250, -120, 200, X(e, "产品里程碑", "Product milestones")), Y([-210, 10], [245, 10], "#94A3B8", A.arrow)];
			return t.forEach((e, t) => {
				let i = -230 + t * 145;
				r.push(J(M.ellipse, i, -12, 44, 44, "", n[t]), J(M.roundRectangle, i - 35, 62, 114, 48, e, n[t], "12"), Y([i + 22, 32], [i + 22, 62], "#94A3B8", A.none));
			}), r;
		}
	},
	{
		id: "tech-architecture",
		categories: ["technology"],
		zh: "技术架构图",
		en: "Technical architecture",
		build: (e) => {
			let t = [
				[
					X(e, "访问层", "Client"),
					[
						"Web",
						"Mobile",
						"API"
					],
					"blue"
				],
				[
					X(e, "服务层", "Services"),
					[
						X(e, "用户服务", "User"),
						X(e, "业务服务", "Business"),
						X(e, "消息服务", "Message")
					],
					"purple"
				],
				[
					X(e, "数据层", "Data"),
					[
						"MySQL",
						"Redis",
						"Object Storage"
					],
					"green"
				]
			], n = [];
			return t.forEach(([e, r, i], a) => {
				let o = -170 + a * 135;
				n.push(It(-280, o + 20, 90, e)), r.forEach((e, r) => {
					let s = -155 + r * 150;
					n.push(J(M.roundRectangle, s, o, 120, 54, e, i, "11")), a < t.length - 1 && n.push(Y([s + 60, o + 54], [s + 60, o + 81], "#8993A4"));
				});
			}), n;
		}
	},
	{
		id: "api-request-flow",
		categories: ["hot", "technology"],
		zh: "API 请求链路",
		en: "API request flow",
		build: (e) => {
			let t = [
				X(e, "客户端", "Client"),
				"API Gateway",
				X(e, "鉴权服务", "Auth"),
				X(e, "业务服务", "Service"),
				"Database"
			], n = [
				"blue",
				"indigo",
				"purple",
				"cyan",
				"green"
			], r = [];
			return t.forEach((e, i) => {
				let a = -340 + i * 170;
				r.push(J(M.roundRectangle, a, -30, 125, 60, e, n[i], "11")), i < t.length - 1 && r.push(Y([a + 125, 0], [a + 170, 0]));
			}), r;
		}
	},
	{
		id: "cicd-pipeline",
		categories: ["hot", "technology"],
		zh: "CI/CD 发布流水线",
		en: "CI/CD pipeline",
		build: (e) => {
			let t = [
				X(e, "提交代码", "Commit"),
				X(e, "构建镜像", "Build"),
				X(e, "自动化测试", "Test"),
				X(e, "部署发布", "Deploy")
			], n = [
				"blue",
				"purple",
				"orange",
				"green"
			], r = [It(-300, -110, 240, X(e, "CI/CD 发布流水线", "CI/CD pipeline"))];
			return t.forEach((e, i) => {
				let a = -290 + i * 195;
				r.push(J(P.process, a, -15, 145, 60, e, n[i], "11")), i < t.length - 1 && r.push(Y([a + 145, 15], [a + 195, 15]));
			}), r;
		}
	},
	{
		id: "database-er-model",
		categories: ["hot", "technology"],
		zh: "数据库 ER 图",
		en: "Database ER diagram",
		build: (e) => {
			let t = X(e, "用户\nid\nname", "User\nid\nname"), n = X(e, "订单\nid\nuser_id", "Order\nid\nuser_id"), r = X(e, "订单明细\nid\norder_id", "Order item\nid\norder_id");
			return [
				J(M.rectangle, -300, -54, 130, 108, t, "blue", "11"),
				J(M.rectangle, -65, -54, 130, 108, n, "purple", "11"),
				J(M.rectangle, 170, -54, 130, 108, r, "green", "11"),
				Y([-170, 0], [-65, 0], "#7A8699", A.none),
				Y([65, 0], [170, 0], "#7A8699", A.none)
			];
		}
	},
	{
		id: "frontend-module-map",
		categories: ["hot", "technology"],
		zh: "前端模块架构",
		en: "Frontend module map",
		build: (e) => {
			let t = X(e, "Web 应用", "Web app"), n = [
				X(e, "路由", "Router"),
				X(e, "页面模块", "Pages"),
				X(e, "状态管理", "State"),
				X(e, "组件库", "UI kit")
			], r = [
				"blue",
				"purple",
				"cyan",
				"green"
			], i = [J(M.roundRectangle, -75, -155, 150, 56, t, "indigo")];
			return n.forEach((e, t) => {
				let n = -300 + t * 165;
				i.push(J(M.roundRectangle, n, 20, 130, 52, e, r[t], "11"), Y([0, -99], [n + 65, 20]));
			}), i;
		}
	},
	{
		id: "production-troubleshooting",
		categories: ["technology"],
		zh: "线上故障排查",
		en: "Production troubleshooting",
		build: (e) => {
			let t = X(e, "告警", "Alert"), n = [
				X(e, "服务状态", "Service health"),
				X(e, "日志与指标", "Logs & metrics"),
				X(e, "依赖服务", "Dependencies")
			], r = [
				J(P.terminal, -70, -155, 140, 52, t, "orange"),
				J(P.decision, -75, -55, 150, 82, X(e, "是否可复现？", "Reproducible?"), "yellow", "11"),
				Y([0, -103], [0, -55])
			];
			return n.forEach((e, t) => {
				let n = -260 + t * 190;
				r.push(J(M.roundRectangle, n, 100, 140, 50, e, [
					"blue",
					"purple",
					"green"
				][t], "11"), Y([0, 27], [n + 70, 100]));
			}), r;
		}
	},
	{
		id: "idea-map",
		categories: ["thinking", "product"],
		zh: "产品创意图",
		en: "Product idea map",
		build: (e) => {
			let t = X(e, "产品创意", "Product idea"), n = [
				[
					-245,
					-140,
					X(e, "用户", "Users"),
					"blue"
				],
				[
					110,
					-140,
					X(e, "场景", "Scenarios"),
					"purple"
				],
				[
					-245,
					100,
					X(e, "价值", "Value"),
					"green"
				],
				[
					110,
					100,
					X(e, "风险", "Risks"),
					"orange"
				]
			], r = [J(M.ellipse, -72, -42, 144, 84, t, "yellow")];
			return n.forEach(([e, t, n, i]) => {
				r.push(J(M.roundRectangle, e, t, 135, 54, n, i), Y([e < 0 ? e + 135 : e, t < 0 ? t + 54 : t], [e < 0 ? -62 : 62, t < 0 ? -25 : 25], "#8993A4", A.none));
			}), r;
		}
	},
	{
		id: "user-experience-map",
		categories: ["product", "thinking"],
		zh: "用户体验地图",
		en: "User experience map",
		build: (e) => {
			let t = X(e, "用户目标", "User goal"), n = [
				X(e, "认知", "Discover"),
				X(e, "使用", "Use"),
				X(e, "复购", "Return")
			], r = [J(M.ellipse, -86, -34, 172, 68, t, "yellow")];
			return n.forEach((e, t) => {
				let n = -280 + t * 190;
				r.push(J(M.roundRectangle, n, 100, 140, 52, e, [
					"blue",
					"purple",
					"green"
				][t])), r.push(Y([0, 34], [n + 70, 100]));
			}), r;
		}
	},
	{
		id: "service-topology",
		categories: ["technology"],
		zh: "服务拓扑图",
		en: "Service topology",
		build: (e) => {
			let t = X(e, "客户端", "Client"), n = [
				"API",
				X(e, "用户服务", "User"),
				X(e, "订单服务", "Order")
			], r = [J(M.roundRectangle, -70, -170, 140, 52, t, "blue")];
			return n.forEach((e, t) => {
				let n = -260 + t * 190;
				r.push(J(M.roundRectangle, n, -30, 140, 52, e, "purple"), Y([0, -118], [n + 70, -30]));
			}), r.push(J(P.database, -70, 100, 140, 58, X(e, "数据库", "Database"), "green")), n.forEach((e, t) => {
				let n = -260 + t * 190;
				r.push(Y([n + 70, 22], [0, 100]));
			}), r;
		}
	},
	{
		id: "release-checklist",
		categories: ["technology", "teamwork"],
		zh: "发布检查清单",
		en: "Release checklist",
		build: (e) => {
			let t = [
				X(e, "代码冻结", "Code freeze"),
				X(e, "自动化测试", "Automated tests"),
				X(e, "灰度发布", "Canary release"),
				X(e, "全量上线", "Full release")
			];
			return t.flatMap((e, n) => {
				let r = -300 + n * 200;
				return [J(P.process, r, -30, 150, 60, e, n === 3 ? "green" : "gray"), ...n < t.length - 1 ? [Y([r + 150, 0], [r + 200, 0])] : []];
			});
		}
	}
], Rt = "lakex-drawnix-custom-materials-v1", zt = [
	{
		key: "hot",
		zh: "热门推荐",
		en: "Popular",
		icon: "🔥"
	},
	{
		key: "teamwork",
		zh: "团队协作",
		en: "Teamwork"
	},
	{
		key: "product",
		zh: "产品设计",
		en: "Product"
	},
	{
		key: "technology",
		zh: "技术研发",
		en: "Technology"
	},
	{
		key: "thinking",
		zh: "思维方式",
		en: "Thinking"
	}
], Bt = (e) => JSON.parse(JSON.stringify(e)), Vt = (e) => !e || typeof e != "object" ? "" : "text" in e && typeof e.text == "string" ? e.text : "children" in e && Array.isArray(e.children) ? e.children.map(Vt).join("") : "", Ht = (e) => {
	let t = e.flatMap((e) => e.points ?? []);
	if (!t.length) return {
		x: -300,
		y: -220,
		width: 600,
		height: 440
	};
	let n = t.map((e) => e[0]), r = t.map((e) => e[1]), i = Math.min(...n), a = Math.min(...r), o = Math.max(...n), s = Math.max(...r), c = Math.max(18, Math.min(o - i, s - a) * .08);
	return {
		x: i - c,
		y: a - c,
		width: Math.max(1, o - i + c * 2),
		height: Math.max(1, s - a + c * 2)
	};
};
function Ut({ element: e }) {
	let [t, n] = e.points, r = Math.min(t[0], n[0]), i = Math.min(t[1], n[1]), a = Math.abs(n[0] - t[0]), o = Math.abs(n[1] - t[1]), s = r + a / 2, c = i + o / 2, l = e.fill && e.fill !== "none" ? e.fill : "#fff", u = e.strokeColor || "#718096", d = Vt(e.text), f = {
		fill: l,
		stroke: u,
		strokeWidth: e.strokeWidth || 1.5
	}, p;
	if (e.shape === M.ellipse) p = /* @__PURE__ */ V("ellipse", {
		cx: s,
		cy: c,
		rx: a / 2,
		ry: o / 2,
		...f
	});
	else if (e.shape === M.diamond || e.shape === P.decision) p = /* @__PURE__ */ V("path", {
		d: `M ${s} ${i} L ${r + a} ${c} L ${s} ${i + o} L ${r} ${c} Z`,
		...f
	});
	else if (e.shape === M.triangle) p = /* @__PURE__ */ V("path", {
		d: `M ${s} ${i} L ${r + a} ${i + o} L ${r} ${i + o} Z`,
		...f
	});
	else {
		let t = e.shape === M.roundRectangle || e.shape === P.terminal;
		p = /* @__PURE__ */ V("rect", {
			x: r,
			y: i,
			width: a,
			height: o,
			rx: t ? Math.min(o / 2, 14) : 2,
			...f
		});
	}
	return /* @__PURE__ */ H("g", { children: [p, d && /* @__PURE__ */ V("text", {
		x: s,
		y: c,
		fill: "#344054",
		fontSize: Math.max(10, Math.min(14, o * .25)),
		textAnchor: "middle",
		dominantBaseline: "central",
		children: d.length > 18 ? `${d.slice(0, 17)}…` : d
	})] });
}
function Wt({ elements: e }) {
	let t = Ht(e);
	return /* @__PURE__ */ H("svg", {
		className: "lakex-material-card__preview",
		viewBox: `${t.x} ${t.y} ${t.width} ${t.height}`,
		preserveAspectRatio: "xMidYMid meet",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ V("defs", { children: /* @__PURE__ */ V("marker", {
			id: "lakex-material-preview-arrow",
			markerWidth: "7",
			markerHeight: "7",
			refX: "6",
			refY: "3.5",
			orient: "auto",
			children: /* @__PURE__ */ V("path", {
				d: "M0,0 L7,3.5 L0,7 Z",
				fill: "#7A8699"
			})
		}) }), e.map((e) => {
			if (e.type === "geometry") return /* @__PURE__ */ V(Ut, { element: e }, e.id);
			let t = e;
			return !Array.isArray(t.points) || t.points.length < 2 ? null : /* @__PURE__ */ V("polyline", {
				points: t.points.map((e) => e.join(",")).join(" "),
				fill: "none",
				stroke: t.strokeColor || "#7A8699",
				strokeWidth: t.strokeWidth || 1.5,
				markerEnd: t.target?.marker && t.target.marker !== "none" ? "url(#lakex-material-preview-arrow)" : void 0
			}, e.id);
		})]
	});
}
var Gt = () => /* @__PURE__ */ H("svg", {
	viewBox: "0 0 24 24",
	"aria-hidden": "true",
	children: [
		/* @__PURE__ */ V("path", { d: "M5 13.5h12.5v6H5z" }),
		/* @__PURE__ */ V("path", { d: "m7 13.5 3.1-5 3.2 5M16.5 4.5v4M14.5 6.5h4M19 10.5v2M18 11.5h2" }),
		/* @__PURE__ */ V("circle", {
			cx: "6.5",
			cy: "7",
			r: "1.5"
		})
	]
}), Kt = () => /* @__PURE__ */ V("svg", {
	viewBox: "0 0 24 24",
	"aria-hidden": "true",
	children: /* @__PURE__ */ V("path", { d: "M5 5l14 14M19 5 5 19" })
}), qt = () => {
	if (typeof window > "u") return [];
	try {
		let e = JSON.parse(window.localStorage.getItem(Rt) || "[]");
		return Array.isArray(e) ? e : [];
	} catch {
		return [];
	}
}, Jt = (e) => {
	if (typeof window < "u") try {
		window.localStorage.setItem(Rt, JSON.stringify(e));
	} catch {}
}, Yt = {
	async load() {
		return qt();
	},
	async save({ name: e, elements: t, width: n, height: r }) {
		let i = qt(), a = {
			id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
			name: e,
			createdAt: Date.now(),
			elements: t,
			...n === void 0 ? {} : { width: n },
			...r === void 0 ? {} : { height: r }
		};
		return Jt([a, ...i]), a;
	},
	async remove(e) {
		Jt(qt().filter((t) => t.id !== e));
	}
}, Xt = e.forwardRef(function({ board: t, locale: n, dark: r, toolbarHost: o, onOpen: l, materialStorage: f }, m) {
	let g = f ?? Yt, [_, v] = e.useState(!1), [S, C] = e.useState("recommended"), [T, E] = e.useState("hot"), [D, O] = e.useState([]), [A, j] = e.useState(null), [M, N] = e.useState(null), [P, ee] = e.useState(""), F = e.useRef(null), I = e.useRef(null), te = e.useRef(null), ne = e.useRef(null), re = e.useRef({}), ie = e.useRef(null), L = n === "zh-CN", R = L ? {
		library: "素材库",
		recommended: "推荐素材",
		custom: "自定义素材",
		close: "关闭素材库",
		emptyTitle: "添加自定义素材",
		emptyStepOne: "步骤一：框选需要添加的内容",
		emptyStepTwo: "步骤二：右键打开菜单，选择“添加到素材库”",
		insert: "插入素材",
		remove: "删除",
		use: "使用",
		saved: "已添加到自定义素材库",
		selectionMissing: "请先选择要添加的图形",
		saveFailed: "素材保存失败，请重试",
		openFolder: "打开素材文件夹",
		folderHint: "素材保存在本机文件夹，可自行拷贝/放置画板文档",
		nameDialogTitle: "添加到素材库",
		nameDialogHint: "为这个自定义素材命名",
		namePlaceholder: "请输入素材名称",
		cancel: "取消",
		confirm: "添加"
	} : {
		library: "Material library",
		recommended: "Recommended",
		custom: "Custom",
		close: "Close material library",
		emptyTitle: "Add custom materials",
		emptyStepOne: "Step 1: Select the content to add.",
		emptyStepTwo: "Step 2: Right-click and choose “Add to material library”.",
		insert: "Insert material",
		remove: "Delete",
		use: "Use",
		saved: "Added to custom materials",
		selectionMissing: "Select shapes to add first",
		saveFailed: "Could not save the material. Please try again.",
		openFolder: "Open materials folder",
		folderHint: "Materials live in a local folder you can copy or drop board documents into",
		nameDialogTitle: "Add to material library",
		nameDialogHint: "Name this custom material",
		namePlaceholder: "Enter a material name",
		cancel: "Cancel",
		confirm: "Add"
	};
	e.useEffect(() => {
		if (!_) return;
		let e = (e) => {
			e.key === "Escape" && v(!1);
		};
		return window.addEventListener("keydown", e), () => window.removeEventListener("keydown", e);
	}, [_]), e.useEffect(() => () => {
		I.current !== null && window.clearTimeout(I.current);
	}, []), e.useEffect(() => {
		if (!M) return;
		let e = window.setTimeout(() => te.current?.select(), 0), t = (e) => {
			e.key === "Escape" && (N(null), ee(""));
		};
		return window.addEventListener("keydown", t), () => {
			window.clearTimeout(e), window.removeEventListener("keydown", t);
		};
	}, [M]);
	let z = (e) => {
		j(e), I.current !== null && window.clearTimeout(I.current), I.current = window.setTimeout(() => {
			I.current = null, j(null);
		}, 2200);
	};
	e.useEffect(() => {
		if (!_) return;
		let e = !0;
		return g.load().then((t) => {
			e && O(t);
		}).catch(() => {}), () => {
			e = !1;
		};
	}, [_, g]);
	let ae = async (e) => {
		try {
			await g.remove(e), O((t) => t.filter((t) => t.id !== e));
		} catch {
			z(R.saveFailed);
		}
	}, oe = () => {
		if (!t) return null;
		let e = b(t);
		if (!e.length) return null;
		let n = Ht(e), r;
		try {
			n = y(t, e, !0), r = t.buildFragment(null, n, d.copy, e)?.elements;
		} catch {}
		let i = r?.length ? r : e;
		if (!i?.length) return null;
		let a = {
			elements: Bt(i),
			width: n.width,
			height: n.height
		};
		return F.current = a, a;
	}, se = () => {
		O(qt()), l?.(), v(!0);
	}, ce = (e, n) => {
		if (!t || !e.length) return;
		k(t, w.drawing), i.updatePointerType(t, c.selection), p(t), u.setSelection(t, null);
		let r = a.getBoardContainer(t).getBoundingClientRect(), o = x(t) ?? [0, 0], l = t.viewport.zoom || 1, f = [o[0] + r.width / 2 / l, o[1] + r.height / 2 / l], m = n ? {
			x: 0,
			y: 0,
			width: n.width,
			height: n.height
		} : Ht(e), g = [f[0] - (m.x + m.width / 2), f[1] - (m.y + m.height / 2)];
		s.withNewBatch(t, () => {
			t.insertFragment({ elements: Bt(e) }, g, d.paste), h(t), p(t), u.setSelection(t, null);
		}), v(!1);
	}, le = () => {
		let e = oe() ?? F.current;
		if (!e) return z(R.selectionMissing), !1;
		let t = D.length;
		return ee(L ? `自定义素材 ${t + 1}` : `Custom material ${t + 1}`), N(e), !0;
	}, ue = async () => {
		if (M) try {
			let e = P.trim() || (L ? `自定义素材 ${D.length + 1}` : `Custom material ${D.length + 1}`), t = await g.save({
				name: e,
				elements: Bt(M.elements),
				...M.width === void 0 ? {} : { width: M.width },
				...M.height === void 0 ? {} : { height: M.height }
			});
			O((e) => [t, ...e.filter((e) => e.id !== t.id)]), C("custom"), l?.(), v(!0), N(null), ee(""), z(R.saved);
		} catch {
			z(R.saveFailed);
		}
	};
	e.useImperativeHandle(m, () => ({
		addSelectionToLibrary: le,
		captureSelection: () => !!oe()
	}));
	let de = (e, t, n, r, i, a) => /* @__PURE__ */ H("article", {
		className: "lakex-material-card",
		children: [
			/* @__PURE__ */ H("button", {
				type: "button",
				className: "lakex-material-card__insert",
				title: `${R.insert}: ${t}`,
				onClick: () => ce(n, i),
				children: [/* @__PURE__ */ V("span", {
					className: "lakex-material-card__canvas",
					children: /* @__PURE__ */ V(Wt, { elements: n })
				}), /* @__PURE__ */ V("span", {
					className: "lakex-material-card__footer",
					children: /* @__PURE__ */ V("span", { children: t })
				})]
			}),
			a && /* @__PURE__ */ H("div", {
				className: "lakex-material-card__details",
				children: [
					/* @__PURE__ */ V("strong", { children: t }),
					/* @__PURE__ */ V("p", { children: a.description }),
					/* @__PURE__ */ V("button", {
						type: "button",
						className: "lakex-material-card__use",
						"aria-label": `${R.use}: ${t}`,
						onPointerDown: (e) => e.stopPropagation(),
						onClick: (e) => {
							e.preventDefault(), e.stopPropagation(), ce(n, i);
						},
						children: R.use
					})
				]
			}),
			r && /* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-material-card__remove",
				"aria-label": `${R.remove}: ${t}`,
				title: R.remove,
				onPointerDown: (e) => {
					e.preventDefault(), e.stopPropagation();
				},
				onClick: (e) => {
					e.preventDefault(), e.stopPropagation(), r();
				},
				children: "×"
			})
		]
	}, e), fe = o ? U(/* @__PURE__ */ V("div", {
		className: "lakex-material-trigger-wrap",
		"data-tooltip": R.library,
		children: /* @__PURE__ */ V("button", {
			type: "button",
			className: "lakex-material-trigger",
			title: R.library,
			"aria-label": R.library,
			"aria-expanded": _,
			onPointerDown: (e) => e.stopPropagation(),
			onClick: se,
			children: /* @__PURE__ */ V(Gt, {})
		})
	}), o) : null;
	return /* @__PURE__ */ H(B, { children: [
		fe,
		A && typeof document < "u" && U(/* @__PURE__ */ H("div", {
			className: "lakex-material-toast",
			"data-theme": r ? "dark" : "light",
			role: "status",
			children: [/* @__PURE__ */ V("span", { children: "✓" }), A]
		}), document.body),
		M && typeof document < "u" && U(/* @__PURE__ */ V("div", {
			className: "lakex-material-name-dialog__backdrop",
			"data-theme": r ? "dark" : "light",
			onPointerDown: (e) => {
				e.target === e.currentTarget && (N(null), ee(""));
			},
			children: /* @__PURE__ */ H("form", {
				className: "lakex-material-name-dialog",
				role: "dialog",
				"aria-modal": "true",
				"aria-labelledby": "lakex-material-name-dialog-title",
				onSubmit: (e) => {
					e.preventDefault(), ue();
				},
				children: [
					/* @__PURE__ */ V("strong", {
						id: "lakex-material-name-dialog-title",
						children: R.nameDialogTitle
					}),
					/* @__PURE__ */ V("span", { children: R.nameDialogHint }),
					/* @__PURE__ */ V("input", {
						ref: te,
						value: P,
						placeholder: R.namePlaceholder,
						onChange: (e) => ee(e.target.value)
					}),
					/* @__PURE__ */ H("div", {
						className: "lakex-material-name-dialog__actions",
						children: [/* @__PURE__ */ V("button", {
							type: "button",
							onClick: () => {
								N(null), ee("");
							},
							children: R.cancel
						}), /* @__PURE__ */ V("button", {
							type: "submit",
							children: R.confirm
						})]
					})
				]
			})
		}), document.body),
		_ && /* @__PURE__ */ V("div", {
			className: "lakex-material-library__backdrop",
			onPointerDown: (e) => {
				e.stopPropagation(), e.target === e.currentTarget && v(!1);
			},
			children: /* @__PURE__ */ H("section", {
				className: "lakex-material-library",
				role: "dialog",
				"aria-modal": "true",
				"aria-label": R.library,
				onPointerDown: (e) => e.stopPropagation(),
				children: [/* @__PURE__ */ H("header", {
					className: "lakex-material-library__header",
					children: [/* @__PURE__ */ V("div", {
						className: "lakex-material-library__main-tabs",
						role: "tablist",
						children: ["recommended", "custom"].map((e) => /* @__PURE__ */ V("button", {
							type: "button",
							role: "tab",
							"aria-selected": S === e,
							onClick: () => C(e),
							children: e === "recommended" ? R.recommended : R.custom
						}, e))
					}), /* @__PURE__ */ V("button", {
						type: "button",
						className: "lakex-material-library__close",
						"aria-label": R.close,
						title: R.close,
						onClick: () => v(!1),
						children: /* @__PURE__ */ V(Kt, {})
					})]
				}), S === "recommended" ? /* @__PURE__ */ H("div", {
					className: "lakex-material-library__recommended",
					children: [/* @__PURE__ */ V("nav", {
						className: "lakex-material-library__categories",
						"aria-label": R.recommended,
						children: zt.map((e) => /* @__PURE__ */ H("button", {
							type: "button",
							role: "tab",
							"aria-selected": e.key === T,
							"aria-pressed": e.key === T,
							onClick: () => {
								let t = ne.current, n = re.current[e.key];
								t && n && (ie.current = e.key, E(e.key), t.scrollTo({
									top: n.offsetTop,
									behavior: "smooth"
								}), window.setTimeout(() => {
									ie.current = null;
								}, 400));
							},
							children: [e.icon && /* @__PURE__ */ V("span", { children: e.icon }), L ? e.zh : e.en]
						}, e.key))
					}), /* @__PURE__ */ V("div", {
						ref: ne,
						className: "lakex-material-library__recommended-scroll",
						onScroll: (e) => {
							if (ie.current) return;
							let t = e.currentTarget;
							if (t.scrollTop + t.clientHeight >= t.scrollHeight - 2) {
								E(zt[zt.length - 1].key);
								return;
							}
							let n = t.scrollTop + Math.min(t.clientHeight * .28, 128), r = zt[0].key;
							for (let e of zt) {
								let t = re.current[e.key];
								t && t.offsetTop <= n && (r = e.key);
							}
							E(r);
						},
						children: zt.map((e) => /* @__PURE__ */ V("section", {
							ref: (t) => {
								re.current[e.key] = t;
							},
							className: "lakex-material-library__recommended-section",
							"aria-label": L ? e.zh : e.en,
							children: /* @__PURE__ */ V("div", {
								className: "lakex-material-library__grid",
								children: Lt.filter((t) => t.categories.includes(e.key)).map((e) => {
									let t = e.build(n);
									return de(e.id, L ? e.zh : e.en, t, void 0, void 0, e.sourceId ? { description: L ? e.descriptionZh || "" : e.descriptionEn || "" } : void 0);
								})
							})
						}, e.key))
					})]
				}) : /* @__PURE__ */ H("div", {
					className: "lakex-material-library__custom",
					children: [g.openFolder && /* @__PURE__ */ H("div", {
						className: "lakex-material-library__folder-row",
						children: [/* @__PURE__ */ V("button", {
							type: "button",
							className: "lakex-material-library__folder-open",
							onClick: () => g.openFolder?.(),
							children: R.openFolder
						}), /* @__PURE__ */ V("span", {
							className: "lakex-material-library__folder-hint",
							children: R.folderHint
						})]
					}), D.length ? /* @__PURE__ */ V("div", {
						className: "lakex-material-library__grid",
						children: D.map((e) => de(e.id, e.name, e.elements, () => void ae(e.id), e.width && e.height ? {
							width: e.width,
							height: e.height
						} : void 0))
					}) : /* @__PURE__ */ H("div", {
						className: "lakex-material-library__empty",
						children: [/* @__PURE__ */ H("div", {
							className: "lakex-material-library__empty-copy",
							children: [
								/* @__PURE__ */ V("strong", { children: R.emptyTitle }),
								/* @__PURE__ */ V("span", { children: R.emptyStepOne }),
								/* @__PURE__ */ V("span", { children: R.emptyStepTwo })
							]
						}), /* @__PURE__ */ H("div", {
							className: "lakex-material-library__empty-illustration",
							"aria-hidden": "true",
							children: [/* @__PURE__ */ H("div", {
								className: "lakex-material-library__empty-selection",
								children: [
									/* @__PURE__ */ V("i", {}),
									/* @__PURE__ */ V("b", {}),
									/* @__PURE__ */ V("em", {})
								]
							}), /* @__PURE__ */ H("div", {
								className: "lakex-material-library__empty-menu",
								children: [
									/* @__PURE__ */ V("i", {}),
									/* @__PURE__ */ V("i", {}),
									/* @__PURE__ */ V("b", { children: L ? "添加到素材库" : "Add to library" }),
									/* @__PURE__ */ V("i", {})
								]
							})]
						})]
					})]
				})]
			})
		})
	] });
});
// src/cards/DrawingBoard/LakexBoardContextMenu.tsx
function Zt({ board: t, locale: n, dark: r, hasContextSelection: i, position: a, onClose: o, onAddText: s, onAddShape: c, onAddLine: l, onAddToMaterialLibrary: u }) {
	let d = e.useRef(null), h = n === "zh-CN", _ = t ? b(t) : [], [v, y] = e.useState([]);
	e.useEffect(() => {
		a && y(t ? b(t) : []);
	}, [a, t]);
	let x = _.length ? _ : v, S = x.length > 0 || i, C = h ? {
		addText: "添加文字",
		addShape: "添加图形",
		addLine: "添加连线",
		duplicate: "创建副本",
		addMaterial: "添加到素材库",
		delete: "删除"
	} : {
		addText: "Add text",
		addShape: "Add shape",
		addLine: "Add connector",
		duplicate: "Duplicate",
		addMaterial: "Add to material library",
		delete: "Delete"
	};
	if (e.useEffect(() => {
		if (!a) return;
		let e = (e) => {
			d.current?.contains(e.target) || o();
		}, t = (e) => {
			e.key === "Escape" && o();
		};
		return document.addEventListener("pointerdown", e, !0), document.addEventListener("keydown", t, !0), () => {
			document.removeEventListener("pointerdown", e, !0), document.removeEventListener("keydown", t, !0);
		};
	}, [o, a]), !t || !a || typeof document > "u") return null;
	let w = Math.max(8, Math.min(a.x, window.innerWidth - 208)), T = Math.max(8, Math.min(a.y, window.innerHeight - 300)), E = (e) => {
		e(), o();
	};
	return U(/* @__PURE__ */ H("div", {
		ref: d,
		className: "lakex-board-context-menu",
		role: "menu",
		"aria-label": h ? "画板菜单" : "Board menu",
		"data-theme": r ? "dark" : "light",
		style: {
			left: w,
			top: T
		},
		onContextMenu: (e) => {
			e.preventDefault(), e.stopPropagation();
		},
		children: [
			/* @__PURE__ */ H("button", {
				type: "button",
				role: "menuitem",
				onClick: () => E(s),
				children: [/* @__PURE__ */ V("span", { children: C.addText }), /* @__PURE__ */ V("kbd", { children: "T" })]
			}),
			/* @__PURE__ */ H("button", {
				type: "button",
				role: "menuitem",
				onClick: () => E(c),
				children: [/* @__PURE__ */ V("span", { children: C.addShape }), /* @__PURE__ */ V("kbd", { children: "S" })]
			}),
			/* @__PURE__ */ H("button", {
				type: "button",
				role: "menuitem",
				onClick: () => E(l),
				children: [/* @__PURE__ */ V("span", { children: C.addLine }), /* @__PURE__ */ V("kbd", { children: "⌘+L" })]
			}),
			/* @__PURE__ */ V("div", { className: "lakex-board-context-menu__divider" }),
			/* @__PURE__ */ H("button", {
				type: "button",
				role: "menuitem",
				disabled: !S,
				onClick: () => E(() => g(t, x)),
				children: [/* @__PURE__ */ V("span", { children: C.duplicate }), /* @__PURE__ */ V("kbd", { children: "⌘+D" })]
			}),
			/* @__PURE__ */ V("button", {
				type: "button",
				role: "menuitem",
				disabled: !S,
				onClick: () => E(() => u()),
				children: /* @__PURE__ */ V("span", { children: C.addMaterial })
			}),
			/* @__PURE__ */ H("button", {
				type: "button",
				role: "menuitem",
				"data-context-action": "delete",
				disabled: !S,
				onClick: () => E(() => {
					p(t), f(t, x), m(t);
				}),
				children: [/* @__PURE__ */ V("span", { children: C.delete }), /* @__PURE__ */ V("kbd", { children: "⌫" })]
			})
		]
	}), document.body);
}
// docs/lakex-drawing-board-json-format-skills.md?raw
var Qt = "# Lakex AI 画板 JSON 格式规范\n\n本文档用于指导 AI 把自然语言描述转换为 Lakex 画板可导入的 JSON。普通图表使用稳定、受控的 AI 中间格式；原生思维导图允许使用受校验的 `plaitValue` 树结构。应用会校验响应，再转换或挂载为原生画板元素。\n\n<!-- AI_RUNTIME_SPEC_START -->\n\n## AI 运行时精简规范\n\n只输出一个合法 JSON 对象，不要 Markdown、代码围栏、解释或注释。\n\n普通画板、流程图、UML、Smart 和 ER 根结构：\n\n`{\"version\":1,\"diagramType\":\"flowchart\",\"title\":\"可选标题\",\"nodes\":[],\"edges\":[]}`\n\n节点结构：\n\n`{\"id\":\"唯一ID\",\"shape\":\"图形\",\"x\":80,\"y\":80,\"width\":180,\"height\":64,\"text\":\"文字\",\"style\":{\"fill\":\"#E8F1FF\",\"strokeColor\":\"#5B8FF9\",\"strokeWidth\":1.5,\"strokeStyle\":\"solid\",\"fontSize\":14,\"textColor\":\"#273142\"}}`\n\n连线结构：\n\n`{\"id\":\"唯一ID\",\"source\":\"节点ID\",\"target\":\"节点ID\",\"sourceAnchor\":\"bottom\",\"targetAnchor\":\"top\",\"label\":\"可选文字\",\"style\":{\"lineType\":\"elbow\",\"strokeColor\":\"#697586\",\"strokeWidth\":1.5,\"strokeStyle\":\"solid\",\"endMarker\":\"arrow\"}}`\n\n允许的 `shape`：\n\n`rectangle,roundRectangle,ellipse,diamond,triangle,parallelogram,trapezoid,pentagon,hexagon,octagon,cloud,text,process,terminal,decision,data,connector,manualInput,preparation,predefinedProcess,document,multiDocument,database,internalStorage,delay,display,offPage,noteSquare,actor,useCase,component,container,note,package,simpleClass,class,interface,object,componentBox,activityClass,branchMerge,port,combinedFragment,template,activation,deletion`\n\n约束：\n\n- `version` 必须是数字 `1`，不能是字符串。\n- `diagramType` 必须根据用户意图填写为 `board,flowchart,uml,smart,er` 之一，并严格使用第 8 节对应分类的图形和布局规则。\n- ID 只能包含字母、数字、下划线、短横线；全部唯一。\n- 最多 80 个节点、120 条连线。\n- 节点必须使用 `shape` 和 `text` 字段，不能改成 `type`、`label`。\n- 坐标范围 `-5000..5000`；宽 `40..1200`；高 `24..800`。\n- 颜色只能是 `#RRGGBB`，填充可为 `transparent`。\n- 锚点只能是 `top,right,bottom,left`。\n- 线型只能是 `straight,elbow,curve`，箭头只能是 `arrow,none`。\n- 描边样式 `strokeStyle` 只能是 `solid,dashed,dotted`，默认 `solid`。\n- 每条连线必须引用已存在且不同的 source/target 节点。\n- 图形不能重叠；同层节点对齐，间距至少 32；流程图优先从上到下。\n- 连线不得穿过任何非起止节点，平行线段至少间隔 24px；分支节点周围预留至少 48px 连线通道。\n- `decision` 的“是/否”出口必须使用不同 `sourceAnchor`：纵向主流程通常“是”使用 `bottom`，“否”使用 `left` 或 `right`，并把否分支节点放在对应侧；禁止两条分支共用同一出口后重叠。\n- 锚点必须朝向另一个节点：上方来源进入目标用 `targetAnchor:top`，下方来源用 `bottom`，左侧来源用 `left`，右侧来源用 `right`。如果来源中心的 x 落在目标宽度内，禁止从目标 `left/right` 进入；如果来源中心的 y 落在目标高度内，禁止从目标 `top/bottom` 进入。\n- 多条连线进入同一节点且来源方向不同时，必须使用不同 `targetAnchor`；例如上方来源进入 `top`、左侧来源进入 `left`，不能为了对齐而让连线横穿目标图形。\n- 普通节点推荐 180×64，判断节点推荐 180×110。\n- 只要用户要求思维导图、脑图或 mind map，禁止使用 `nodes + edges`，必须返回原生 `plaitValue` 树结构。\n\n思维导图强制根结构：\n\n`{\"plaitValue\":[{\"id\":\"mind_root\",\"type\":\"mind\",\"data\":{\"topic\":{\"children\":[{\"text\":\"中心主题\"}],\"type\":\"paragraph\"}},\"children\":[],\"layout\":\"right\",\"points\":[[0,0]]}]}`\n\n思维导图约束：\n\n- 顶层只能放 `type:\"mind\"` 根节点；所有后代必须是 `type:\"mind_child\"`。\n- 父子关系只通过嵌套 `children` 表达，叶子必须使用 `children:[]`；禁止输出独立 `edges`。\n- 每个节点都必须有唯一 `id` 和 `data.topic`；`topic` 必须是 `{\"children\":[{\"text\":\"文字\"}],\"type\":\"paragraph\"}`。\n- 根节点必须包含 `layout` 和单点 `points`；默认使用 `layout:\"right\"`、`points:[[0,0]]`。后代节点不要输出 `points`。\n- 思维导图响应不要同时输出 `version`、`nodes`、`edges`、`shape`、`x`、`y`、`width` 或 `height`。\n\n<!-- AI_RUNTIME_SPEC_END -->\n\n## 1. 输出要求\n\n1. 只输出一个合法 JSON 对象，不要输出 Markdown 代码块、解释、注释或前后缀。\n2. 普通图表根对象必须包含 `version`、`diagramType`、`nodes`、`edges`；原生思维导图必须改用第 7 节的 `plaitValue`。\n3. 普通图表的 `version` 固定为 `1`。\n4. 所有 `id` 在同一份 JSON 内唯一，只能包含字母、数字、下划线和短横线。\n5. 最多 80 个节点、120 条连线。不要生成孤立且没有信息的装饰元素。\n6. 坐标单位为画板逻辑像素。建议把图形放在 `x=80..1400`、`y=80..900` 范围内。\n7. 图形之间至少保留 32px 间距，避免重叠；同层节点对齐，布局方向保持一致。\n8. 节点文本应简洁。中文通常不超过 20 个字，英文通常不超过 60 个字符。\n9. 不允许输出 HTML、脚本、图片 URL、data URL、事件、函数或 Drawnix/Plait 私有字段。\n\n## 2. 普通图表根对象\n\n```json\n{\n  \"version\": 1,\n  \"diagramType\": \"flowchart\",\n  \"title\": \"可选的图表标题\",\n  \"nodes\": [],\n  \"edges\": []\n}\n```\n\n| 字段      | 类型   | 必填 | 说明                               |\n| --------- | ------ | ---- | ---------------------------------- |\n| `version` | number | 是   | 固定为 `1`                         |\n| `diagramType` | string | 是 | `board,flowchart,uml,smart,er` 之一 |\n| `title`   | string | 否   | 图表标题，应用不会把它自动插入画布 |\n| `nodes`   | array  | 是   | 节点列表                           |\n| `edges`   | array  | 是   | 连线列表                           |\n\n## 3. 节点\n\n```json\n{\n  \"id\": \"node_start\",\n  \"shape\": \"terminal\",\n  \"x\": 120,\n  \"y\": 120,\n  \"width\": 160,\n  \"height\": 64,\n  \"text\": \"开始\",\n  \"style\": {\n    \"fill\": \"#E8F1FF\",\n    \"strokeColor\": \"#5B8FF9\",\n    \"strokeWidth\": 1.5,\n    \"strokeStyle\": \"solid\",\n    \"fontSize\": 14,\n    \"textColor\": \"#273142\"\n  }\n}\n```\n\n### 3.1 节点字段\n\n| 字段     | 类型   | 必填 | 约束                         |\n| -------- | ------ | ---- | ---------------------------- |\n| `id`     | string | 是   | 唯一，1–64 字符              |\n| `shape`  | string | 是   | 必须来自第 3.2 节            |\n| `x`      | number | 是   | 左上角 X，范围 `-5000..5000` |\n| `y`      | number | 是   | 左上角 Y，范围 `-5000..5000` |\n| `width`  | number | 是   | 范围 `40..1200`              |\n| `height` | number | 是   | 范围 `24..800`               |\n| `text`   | string | 否   | 最多 500 字符                |\n| `style`  | object | 否   | 只允许第 3.3 节字段          |\n\n### 3.2 支持的图形\n\n基础图形：\n\n- `rectangle`：矩形\n- `roundRectangle`：圆角矩形\n- `ellipse`：椭圆\n- `diamond`：菱形\n- `triangle`：三角形\n- `parallelogram`：平行四边形\n- `trapezoid`：梯形\n- `pentagon`：五边形\n- `hexagon`：六边形\n- `octagon`：八边形\n- `cloud`：云形\n- `text`：无边框文本\n\n流程图：\n\n- `process`：处理步骤\n- `terminal`：开始或结束\n- `decision`：条件判断\n- `data`：数据输入或输出\n- `connector`：页内连接\n- `manualInput`：手动输入\n- `preparation`：准备\n- `predefinedProcess`：子流程\n- `document`：文档\n- `multiDocument`：多文档\n- `database`：数据库\n- `internalStorage`：内部存储\n- `delay`：延迟\n- `display`：显示\n- `offPage`：页外连接\n- `noteSquare`：注释\n\nSmart：\n\n- `actor`：角色\n- `useCase`：用例\n- `component`：组件\n- `container`：容器\n- `note`：便签\n- `package`：包\n\nUML：\n\n- `actor`：角色\n- `useCase`：用例\n- `component`：组件\n- `container`：容器\n- `note`：便签\n- `package`：包\n- `simpleClass`：简单类\n- `class`：类\n- `interface`：接口\n- `object`：对象\n- `componentBox`：组件框\n- `activityClass`：活动\n- `branchMerge`：分支或合并\n- `port`：端口\n- `combinedFragment`：组合片段\n- `template`：模板\n- `activation`：激活生命线\n- `deletion`：销毁节点\n\nER：\n\n- `rectangle`：实体\n- `roundRectangle`：弱实体\n- `diamond`：关系\n- `ellipse`：属性\n- `parallelogram`：关联实体\n- `class`：带字段明细的实体\n\n### 3.3 节点样式\n\n| 字段          | 类型   | 约束                              |\n| ------------- | ------ | --------------------------------- |\n| `fill`        | string | `#RRGGBB`；透明使用 `transparent` |\n| `strokeColor` | string | `#RRGGBB`                         |\n| `strokeWidth` | number | `0..8`                            |\n| `strokeStyle` | string | `solid`、`dashed`、`dotted`       |\n| `fontSize`    | number | `10..72`                          |\n| `textColor`   | string | `#RRGGBB`                         |\n\n推荐色板：\n\n- 蓝：填充 `#E8F1FF`，描边 `#5B8FF9`\n- 绿：填充 `#EAF8F0`，描边 `#5BB98C`\n- 黄：填充 `#FFF6D9`，描边 `#D9A441`\n- 橙：填充 `#FFF0E6`，描边 `#E58B50`\n- 紫：填充 `#F3EBFF`，描边 `#9B71D1`\n- 灰：填充 `#F3F4F6`，描边 `#8B95A5`\n- 默认正文色：`#273142`\n\n颜色应表达语义并保持一致。普通流程建议使用同一主色，仅给判断、异常或关键节点使用强调色。\n\n## 4. 连线\n\n```json\n{\n  \"id\": \"edge_start_to_check\",\n  \"source\": \"node_start\",\n  \"target\": \"node_check\",\n  \"sourceAnchor\": \"bottom\",\n  \"targetAnchor\": \"top\",\n  \"label\": \"\",\n  \"style\": {\n    \"lineType\": \"elbow\",\n    \"strokeColor\": \"#697586\",\n    \"strokeWidth\": 1.5,\n    \"strokeStyle\": \"solid\",\n    \"endMarker\": \"arrow\"\n  }\n}\n```\n\n### 4.1 连线字段\n\n| 字段           | 类型   | 必填 | 约束                                        |\n| -------------- | ------ | ---- | ------------------------------------------- |\n| `id`           | string | 是   | 唯一，1–64 字符                             |\n| `source`       | string | 是   | 必须引用存在的节点 ID                       |\n| `target`       | string | 是   | 必须引用存在的节点 ID，不能与 `source` 相同 |\n| `sourceAnchor` | string | 否   | `top`、`right`、`bottom`、`left`，默认自动  |\n| `targetAnchor` | string | 否   | `top`、`right`、`bottom`、`left`，默认自动  |\n| `label`        | string | 否   | 最多 120 字符，例如“是”“否”                 |\n| `style`        | object | 否   | 见第 4.2 节                                 |\n\n### 4.2 连线样式\n\n| 字段          | 类型   | 约束                         |\n| ------------- | ------ | ---------------------------- |\n| `lineType`    | string | `straight`、`elbow`、`curve` |\n| `strokeColor` | string | `#RRGGBB`                    |\n| `strokeWidth` | number | `0.5..8`                     |\n| `strokeStyle` | string | `solid`、`dashed`、`dotted`  |\n| `endMarker`   | string | `arrow` 或 `none`            |\n\n默认使用 `elbow` 和 `arrow`。流程方向应通过锚点表达，例如纵向流程使用 `bottom -> top`，横向流程使用 `right -> left`。\n\n### 4.3 防止连线与箭头重叠\n\n- 连线只能在起点和终点处接触节点边界，任何中间线段都不能穿过其他节点。\n- 同一节点有多条出边时，优先分配不同的 `sourceAnchor`；同一节点有多条入边时，优先分配不同的 `targetAnchor`。\n- 纵向流程的普通步骤使用 `bottom -> top`。判断节点的主分支继续向下，使用 `bottom -> top`；另一分支向左或向右展开，使用 `left -> right` 或 `right -> left`。\n- 判断条件的两个出口不得同时使用 `bottom`，否则箭头和“是/否”标签会重叠。默认约定：“是”沿主流程向下，“否”向距离其他节点更远的一侧展开。\n- 分支目标节点必须位于出口方向：从 `left` 离开的目标放在判断节点左侧，从 `right` 离开的目标放在右侧，从 `bottom` 离开的目标放在下方。\n- `targetAnchor` 必须位于面向来源节点的一侧：来源在上方时连接 `top`，来源在下方时连接 `bottom`，来源在左侧时连接 `left`，来源在右侧时连接 `right`。不得选择需要让最后一段连线穿过目标内部才能到达的锚点。\n- 特别注意“斜上方来源”：若来源中心的 x 仍落在目标的 `[x, x + width]` 范围内，应视为上方来源并连接 `top`，不能连接 `left/right`；“斜侧方来源”按相同原则检查 y 投影。\n- 同一目标有多条入边时，根据各来源位置分配不同入口。例如失败节点同时接收上方注册流程和左侧校验流程时，应分别使用 `top` 和 `left`，不能共用入口或让其中一条线穿过失败节点。\n- 两条平行连线的可见线段至少间隔 24px；连线与非起止节点边缘至少间隔 24px；判断节点与分支目标之间建议保留 80px 以上通道。\n- 回流线放在流程外侧，不能逆向穿过主流程节点。回流目标应使用侧边锚点，例如 `top -> left`，不要与主流程的 `bottom -> top` 共用路径。\n- “是”“否”等标签必须属于不同连线并跟随各自出口；标签附近至少保留 16px 空白，不要放在两条线的交叉点或重合线段上。\n\n纵向判断分支推荐结构：\n\n```json\n[\n  {\n    \"id\": \"edge_yes\",\n    \"source\": \"decision_stock\",\n    \"target\": \"deduct_stock\",\n    \"sourceAnchor\": \"bottom\",\n    \"targetAnchor\": \"top\",\n    \"label\": \"是\",\n    \"style\": { \"lineType\": \"elbow\", \"endMarker\": \"arrow\" }\n  },\n  {\n    \"id\": \"edge_no\",\n    \"source\": \"decision_stock\",\n    \"target\": \"sold_out\",\n    \"sourceAnchor\": \"right\",\n    \"targetAnchor\": \"left\",\n    \"label\": \"否\",\n    \"style\": { \"lineType\": \"elbow\", \"endMarker\": \"arrow\" }\n  }\n]\n```\n\n其中 `deduct_stock` 必须位于 `decision_stock` 下方，`sold_out` 必须位于其右侧。若右侧已有节点，则整体镜像到左侧，并改用 `left -> right`。\n\n## 5. 布局规则\n\n- 先确定主方向：流程图优先从上到下，架构图优先从左到右。\n- 同一层级使用相同的 `width`、`height` 和对齐线。\n- 一般节点建议 `width=160..220`、`height=56..88`。\n- 判断节点建议 `width=150..190`、`height=90..120`。\n- UML 类图建议 `width=200..280`、`height=120..220`。\n- 横向节点中心间距建议 240px，纵向节点中心间距建议 140px。\n- 分支汇聚前后留出额外空间，判断分支建议横向中心间距至少 280px，避免连线穿过节点。\n- 先放置节点，再按节点位置分配锚点；若连线会穿过节点，应移动分支节点或切换到另一侧，而不是继续输出重叠连线。\n- 连线只连接语义相关节点，不要用连线绘制装饰边框。\n\n### 5.1 思维导图\n\n思维导图不使用本节的坐标和连线布局规则，也不允许使用普通 `nodes + edges` 图形模拟。必须直接使用第 7 节的原生 `plaitValue` 树结构，由 Plait Mind 组件根据 `children` 和 `layout` 自动计算节点位置与分支连线。\n\n## 6. 普通流程图中间格式示例\n\n用户描述：“生成一个用户提交工单的流程图，审核通过后进入处理中，不通过则退回修改，最后完成。”\n\n模型在使用 `nodes + edges` 模式时应只返回以下 JSON；这段示例是流程图示例，其他类型必须改用第 8 节对应规范，不适用于原生思维导图 `plaitValue` 模式：\n\n```json\n{\n  \"version\": 1,\n  \"diagramType\": \"flowchart\",\n  \"title\": \"工单处理流程\",\n  \"nodes\": [\n    {\n      \"id\": \"start\",\n      \"shape\": \"terminal\",\n      \"x\": 360,\n      \"y\": 80,\n      \"width\": 160,\n      \"height\": 56,\n      \"text\": \"开始\",\n      \"style\": {\n        \"fill\": \"#EAF8F0\",\n        \"strokeColor\": \"#5BB98C\",\n        \"fontSize\": 14,\n        \"textColor\": \"#273142\"\n      }\n    },\n    {\n      \"id\": \"submit\",\n      \"shape\": \"process\",\n      \"x\": 350,\n      \"y\": 190,\n      \"width\": 180,\n      \"height\": 64,\n      \"text\": \"提交工单\"\n    },\n    {\n      \"id\": \"review\",\n      \"shape\": \"decision\",\n      \"x\": 350,\n      \"y\": 310,\n      \"width\": 180,\n      \"height\": 110,\n      \"text\": \"审核通过？\",\n      \"style\": {\n        \"fill\": \"#FFF6D9\",\n        \"strokeColor\": \"#D9A441\"\n      }\n    },\n    {\n      \"id\": \"revise\",\n      \"shape\": \"process\",\n      \"x\": 80,\n      \"y\": 330,\n      \"width\": 180,\n      \"height\": 64,\n      \"text\": \"退回修改\"\n    },\n    {\n      \"id\": \"processing\",\n      \"shape\": \"process\",\n      \"x\": 350,\n      \"y\": 500,\n      \"width\": 180,\n      \"height\": 64,\n      \"text\": \"处理中\"\n    },\n    {\n      \"id\": \"done\",\n      \"shape\": \"terminal\",\n      \"x\": 360,\n      \"y\": 630,\n      \"width\": 160,\n      \"height\": 56,\n      \"text\": \"完成\",\n      \"style\": {\n        \"fill\": \"#EAF8F0\",\n        \"strokeColor\": \"#5BB98C\"\n      }\n    }\n  ],\n  \"edges\": [\n    {\n      \"id\": \"e1\",\n      \"source\": \"start\",\n      \"target\": \"submit\",\n      \"sourceAnchor\": \"bottom\",\n      \"targetAnchor\": \"top\"\n    },\n    {\n      \"id\": \"e2\",\n      \"source\": \"submit\",\n      \"target\": \"review\",\n      \"sourceAnchor\": \"bottom\",\n      \"targetAnchor\": \"top\"\n    },\n    {\n      \"id\": \"e3\",\n      \"source\": \"review\",\n      \"target\": \"processing\",\n      \"sourceAnchor\": \"bottom\",\n      \"targetAnchor\": \"top\",\n      \"label\": \"是\"\n    },\n    {\n      \"id\": \"e4\",\n      \"source\": \"review\",\n      \"target\": \"revise\",\n      \"sourceAnchor\": \"left\",\n      \"targetAnchor\": \"right\",\n      \"label\": \"否\"\n    },\n    {\n      \"id\": \"e5\",\n      \"source\": \"revise\",\n      \"target\": \"submit\",\n      \"sourceAnchor\": \"top\",\n      \"targetAnchor\": \"left\"\n    },\n    {\n      \"id\": \"e6\",\n      \"source\": \"processing\",\n      \"target\": \"done\",\n      \"sourceAnchor\": \"bottom\",\n      \"targetAnchor\": \"top\"\n    }\n  ]\n}\n```\n\n注意：实际响应不能包含上面的 Markdown 代码围栏，只包含 JSON 对象。若生成原生思维导图，则应改用第 7 节的 `{ \"plaitValue\": [...] }` 根结构。\n\n<!-- AI_NATIVE_MIND_SPEC_START -->\n\n## 7. AI 原生思维导图 `plaitValue` 规范\n\n`plaitValue` 是思维导图组件和画板卡片使用的原生 Plait 元素数组。普通图表继续使用 `version + nodes + edges`，但 AI 生成思维导图时必须直接返回 `{ \"plaitValue\": [...] }`。不要套用 `drawnix`、`elements` 或其他持久化包裹结构。\n\n### 7.1 原生思维导图结构\n\n思维导图不是由独立的 `edges` 元素组成，而是由一棵嵌套树组成：\n\n- 根节点的 `type` 是 `mind`；兼容旧数据时也可能看到 `mindmap`。\n- 子孙节点的 `type` 是 `mind_child`，关系由父节点的 `children` 表达。\n- 每个节点都必须有唯一 `id`、`data` 和 `children`；叶子节点使用空数组 `children: []`。\n- `data.topic` 是 Slate 段落，不是普通字符串，结构固定为 `{ \"children\": [{ \"text\": \"...\" }], \"type\": \"paragraph\" }`。\n- 根节点通常有 `layout` 和单点 `points`。`points` 是根节点左上角逻辑坐标，格式为 `[[x, y]]`，不是普通图形的 `[[left, top], [right, bottom]]`。\n- `layout` 支持 `right`、`left`、`standard`、`upward`、`downward`，以及 `right-bottom-indented`、`right-top-indented`、`left-top-indented`、`left-bottom-indented`。\n- `rightNodeCount` 用于 `standard` 布局区分根节点左右分支；没有左右分支时可以省略。不要把它写到子节点上。\n- `fill`、`strokeColor`、`strokeWidth`、`strokeStyle`、`shape`、`branchColor`、`branchWidth`、`branchShape`、`isCollapsed`、`manualWidth` 等是可选的原生样式或布局字段，应使用项目已有值，不要创造新的字段名。\n- `shape` 的原生思维导图值是 `round-rectangle` 或 `underline`；它与 AI 中间格式的 `roundRectangle` 不是同一个字段值。\n\n最小可用的原生思维导图示例：\n\n```json\n{\n  \"plaitValue\": [\n    {\n      \"id\": \"tnpPz\",\n      \"type\": \"mind\",\n      \"data\": {\n        \"topic\": {\n          \"children\": [{ \"text\": \"中心主题\" }],\n          \"type\": \"paragraph\"\n        }\n      },\n      \"children\": [\n        {\n          \"id\": \"ntyaw\",\n          \"type\": \"mind_child\",\n          \"data\": {\n            \"topic\": {\n              \"children\": [{ \"text\": \"1111\" }],\n              \"type\": \"paragraph\"\n            }\n          },\n          \"children\": []\n        },\n        {\n          \"id\": \"xNewH\",\n          \"type\": \"mind_child\",\n          \"data\": {\n            \"topic\": {\n              \"children\": [{ \"text\": \"22222\" }],\n              \"type\": \"paragraph\"\n            }\n          },\n          \"children\": []\n        }\n      ],\n      \"layout\": \"right\",\n      \"points\": [[0, 0]]\n    }\n  ]\n}\n```\n\n带二级分支时，只需继续嵌套 `children`，不要新增 `edges`：\n\n```json\n{\n  \"id\": \"ntyaw\",\n  \"type\": \"mind_child\",\n  \"data\": {\n    \"topic\": {\n      \"children\": [{ \"text\": \"用户系统\" }],\n      \"type\": \"paragraph\"\n    }\n  },\n  \"children\": [\n    {\n      \"id\": \"ntyaw-login\",\n      \"type\": \"mind_child\",\n      \"data\": {\n        \"topic\": {\n          \"children\": [{ \"text\": \"登录\" }],\n          \"type\": \"paragraph\"\n        }\n      },\n      \"children\": []\n    }\n  ]\n}\n```\n\n### 7.2 原生思维导图与 AI 格式的转换边界\n\n保存或恢复卡片时读取 `value.plaitValue`。调用 AI 时，普通图表使用 `nodes + edges`，需要通过 `convertAIBoardDocument` 转换；原生思维导图可以直接使用 `{ \"plaitValue\": [...] }`，应用只做安全校验、字段规范化和容器提取，然后通过原生 Mind 插入流程挂载。不要把 `mind_child` 拆成普通几何节点或独立 `edges`；必须保持父子嵌套结构，否则会出现 `mind element has not been mounted` 或无法计算节点边界的问题。\n\n两种响应格式的处理边界如下：\n\n| AI 响应根结构 | 适用场景 | 应用处理 |\n| --- | --- | --- |\n| `{ \"version\": 1, \"diagramType\": \"...\", \"nodes\": [], \"edges\": [] }` | 普通画板、流程图、UML、Smart、ER | 按 `diagramType` 校验图形集合，再转换为 geometry / arrow-line 元素 |\n| `{ \"plaitValue\": [{ \"type\": \"mind\", \"children\": [...] }] }` | 所有思维导图、脑图、mind map 请求 | 提取并校验原生树，直接挂载为 `mind` 元素 |\n\n因此，你给出的 `plaitValue` 不需要再转换成 `nodes + edges`；只需要保留完整的 `mind` / `mind_child` 树结构，并作为 AI 响应的根对象返回。\n\n<!-- AI_NATIVE_MIND_SPEC_END -->\n\n<!-- AI_DIAGRAM_TYPE_SPEC_START -->\n\n## 8. 流程图、UML、Smart 与 ER 分类规范\n\n除原生思维导图外，AI 必须先识别用户需要的图表类型，并在根对象中填写对应的 `diagramType`。除非用户明确要求混合图，否则禁止跨分类借用图形；存在对应语义图形时，不能用普通矩形代替。\n\n类型选择优先级：\n\n- 操作步骤、审批、业务流转、条件分支、异常回退：`flowchart`。\n- 用例图、类图、组件图、活动图、时序或系统建模：`uml`。\n- 角色协作、概念关系、系统模块、容器和便签式架构表达：`smart`。\n- 数据库表、实体、属性、主外键和实体关系：`er`。\n- 只是自由排版、信息卡片或无法归入以上类型：`board`。\n- 思维导图、脑图、mind map 不使用 `diagramType`，必须改用第 7 节的原生 `plaitValue`。\n\n### 8.1 流程图 `flowchart`\n\n只使用 `process,terminal,decision,data,connector,manualInput,preparation,predefinedProcess,document,multiDocument,database,internalStorage,delay,display,offPage,noteSquare,text`。\n\n- 开始和结束必须使用 `terminal`；普通操作使用 `process`；条件分支使用 `decision`，不能用普通 `diamond` 代替。\n- 输入输出使用 `data`，数据存储按语义使用 `database` 或 `internalStorage`，可复用流程使用 `predefinedProcess`。\n- 主流程优先自上而下。判断节点的不同出口必须使用不同锚点，并在连线 `label` 中明确“是/否”“成功/失败”等条件。\n- 流转线默认 `endMarker:\"arrow\"`；注释线才允许 `endMarker:\"none\"`。\n\n### 8.2 UML `uml`\n\n只使用 `actor,useCase,component,container,note,package,simpleClass,class,interface,object,componentBox,activityClass,branchMerge,port,combinedFragment,template,activation,deletion,text`。\n\n按 UML 子类型选择图形：\n\n- 用例图：参与者用 `actor`，用例用 `useCase`，系统边界用 `container`。\n- 类图：类用 `class` 或 `simpleClass`，接口用 `interface`，实例用 `object`，泛型定义用 `template`。`class/interface` 的 `text` 第一行是名称，后续行是属性或方法。\n- 组件图：组件用 `component` 或 `componentBox`，分组用 `package/container`，接口连接点用 `port`。\n- 活动图：活动使用 `activityClass`，判断或汇合使用 `branchMerge`。\n- 时序表达：参与对象使用 `actor/object`，生命期激活使用 `activation`，组合条件使用 `combinedFragment`，销毁点使用 `deletion`。\n\nUML 连线的 `label` 应写明关系语义，如“继承”“实现”“依赖”“关联”“包含”。继承、实现或有向依赖使用 `endMarker:\"arrow\"`；普通关联使用 `endMarker:\"none\"`。同一层的类或组件应对齐，并为关系文字预留空间。\n\n### 8.3 Smart `smart`\n\n只使用 `actor,useCase,component,container,note,package,text`。\n\n- 人员或外部参与方使用 `actor`，目标或能力使用 `useCase`，模块使用 `component`，边界或系统域使用 `container`。\n- 同一业务域用 `package` 分组，补充说明使用 `note`，不能把便签作为流程节点。\n- Smart 图用于高层概念、协作和架构关系，不应混入流程图的 `decision/process` 或 UML 类明细图形。\n- 布局优先从左到右：角色在左、能力或组件居中、容器或系统边界在右；关联线通常使用 `endMarker:\"none\"`，存在明确方向时才使用箭头。\n\n### 8.4 ER `er`\n\n只使用 `rectangle,roundRectangle,diamond,ellipse,parallelogram,class,text`。\n\n- 实体使用 `rectangle`；弱实体使用 `roundRectangle`；关系使用 `diamond`；属性使用 `ellipse`；关联实体使用 `parallelogram`。\n- 需要展示表字段时使用 `class`：第一行是实体名，后续每行一个字段，可用 `PK`、`FK` 标记主键和外键。\n- ER 关系线使用 `endMarker:\"none\"`。基数写入 `label`，使用 `1:1`、`1:N`、`M:N`、`0..1` 或 `0..N` 等明确标记。\n- 实体按主要关系横向或网格排布；关系菱形位于关联实体之间，属性靠近所属实体。禁止连线穿过其他实体或属性。\n- 关系节点必须同时连接至少两个实体；属性只能连接所属实体，不得形成独立业务流程。\n\n### 8.5 分类校验\n\n应用会根据 `diagramType` 校验每个节点的 `shape`。如果 UML、Smart、ER 或流程图使用了其他分类的图形，整份 AI 响应会被拒绝；因此必须先选类型，再生成节点和连线。\n\n<!-- AI_DIAGRAM_TYPE_SPEC_END -->\n", $t = "<!-- AI_RUNTIME_SPEC_START -->", en = "<!-- AI_RUNTIME_SPEC_END -->", tn = "<!-- AI_NATIVE_MIND_SPEC_START -->", nn = "<!-- AI_NATIVE_MIND_SPEC_END -->", rn = "<!-- AI_DIAGRAM_TYPE_SPEC_START -->", an = "<!-- AI_DIAGRAM_TYPE_SPEC_END -->", on = (e, t, n) => {
	let r = e.indexOf(t), i = e.indexOf(n);
	return r < 0 || i <= r ? e : e.slice(r + t.length, i).trim();
}, sn = on(Qt, $t, en), cn = on(Qt, tn, nn), ln = [
	"你是 Lakex AI 画板数据生成器。",
	"请严格遵守下面的格式规范，根据用户描述生成一份可以直接导入画板的 JSON。",
	"最终响应只能包含 JSON 对象，不能包含 Markdown 代码围栏、解释或注释。",
	"",
	sn,
	"",
	"以下是流程图、UML、Smart 和 ER 必须分别使用的分类规范：",
	on(Qt, rn, an),
	"",
	"以下是思维导图必须直接使用的第 7 条原生规范：",
	cn
].join("\n"), un = {
	rectangle: M.rectangle,
	roundRectangle: M.roundRectangle,
	ellipse: M.ellipse,
	diamond: M.diamond,
	triangle: M.triangle,
	parallelogram: M.parallelogram,
	trapezoid: M.trapezoid,
	pentagon: M.pentagon,
	hexagon: M.hexagon,
	octagon: M.octagon,
	cloud: M.cloud,
	text: M.text,
	process: P.process,
	terminal: P.terminal,
	decision: P.decision,
	data: P.data,
	connector: P.connector,
	manualInput: P.manualInput,
	preparation: P.preparation,
	predefinedProcess: P.predefinedProcess,
	document: P.document,
	multiDocument: P.multiDocument,
	database: P.database,
	internalStorage: P.internalStorage,
	delay: P.delay,
	display: P.display,
	offPage: P.offPage,
	noteSquare: P.noteSquare,
	actor: F.actor,
	useCase: F.useCase,
	component: F.component,
	container: F.container,
	note: F.note,
	package: F.package,
	simpleClass: F.simpleClass,
	class: F.class,
	interface: F.interface,
	object: F.object,
	componentBox: F.componentBox,
	activityClass: F.activityClass,
	branchMerge: F.branchMerge,
	port: F.port,
	combinedFragment: F.combinedFragment,
	template: F.template,
	activation: F.activation,
	deletion: F.deletion
}, dn = {
	flowchart: /* @__PURE__ */ new Set([
		"process",
		"terminal",
		"decision",
		"data",
		"connector",
		"manualInput",
		"preparation",
		"predefinedProcess",
		"document",
		"multiDocument",
		"database",
		"internalStorage",
		"delay",
		"display",
		"offPage",
		"noteSquare",
		"text"
	]),
	smart: /* @__PURE__ */ new Set([
		"actor",
		"useCase",
		"component",
		"container",
		"note",
		"package",
		"text"
	]),
	uml: /* @__PURE__ */ new Set([
		"actor",
		"useCase",
		"component",
		"container",
		"note",
		"package",
		"simpleClass",
		"class",
		"interface",
		"object",
		"componentBox",
		"activityClass",
		"branchMerge",
		"port",
		"combinedFragment",
		"template",
		"activation",
		"deletion",
		"text"
	]),
	er: /* @__PURE__ */ new Set([
		"rectangle",
		"roundRectangle",
		"diamond",
		"ellipse",
		"parallelogram",
		"class",
		"text"
	])
}, fn = new Map(Object.entries(un).map(([e, t]) => [t, e])), Z = (e) => !!e && typeof e == "object" && !Array.isArray(e), pn = (e, t, n) => Math.min(n, Math.max(t, e)), Q = (e, t, n, r) => {
	let i = typeof e == "number" ? e : Number(e);
	return Number.isFinite(i) ? pn(i, n, r) : t;
}, $ = (e, t, n = "") => typeof e == "string" ? e.slice(0, t) : n, mn = (e, t, n = !1) => n && e === "transparent" ? "transparent" : typeof e == "string" && /^#[0-9a-f]{6}$/i.test(e) ? e.toUpperCase() : t, hn = (e) => e === "top" || e === "right" || e === "bottom" || e === "left" ? e : void 0, gn = (e) => e === "board" || e === "flowchart" || e === "uml" || e === "smart" || e === "er" ? e : void 0, _n = (e) => e === T.dashed || e === T.dotted ? e : T.solid, vn = (e, t) => Math.max(0, Math.min(e.x + e.width, t.x + t.width) - Math.max(e.x, t.x)) * Math.max(0, Math.min(e.y + e.height, t.y + t.height) - Math.max(e.y, t.y)) / Math.min(e.width * e.height, t.width * t.height), yn = (e, t) => {
	if (e.length < 2) return e;
	let n = 0;
	for (let t = 0; t < e.length; t += 1) for (let r = t + 1; r < e.length; r += 1) vn(e[t], e[r]) >= .35 && (n += 1);
	if (n < e.length - 1) return e;
	let r = new Map(e.map((e) => [e.id, e])), i = /* @__PURE__ */ new Map(), a = /* @__PURE__ */ new Map();
	e.forEach((e) => {
		i.set(e.id, []), a.set(e.id, 0);
	}), t.forEach((e) => {
		r.has(e.source) && r.has(e.target) && (i.get(e.source)?.push(e.target), a.set(e.target, (a.get(e.target) ?? 0) + 1));
	});
	let o = e.filter((e) => a.get(e.id) === 0).map((e) => e.id);
	if (!(o.length > 0 && t.length === e.length - o.length && [...a.values()].every((e) => e <= 1))) {
		let t = Math.max(1, Math.ceil(Math.sqrt(e.length)));
		return e.map((e, n) => ({
			...e,
			x: 120 + n % t * 320,
			y: 120 + Math.floor(n / t) * 180
		}));
	}
	let s = new Map(e.map((e) => [e.id, { ...e }])), c = Math.max(...e.map((e) => e.width), 180) + 160, l = Math.max(...e.map((e) => e.height), 64) + 72, u = 120, d = /* @__PURE__ */ new Set(), f = (e, t) => {
		if (d.has(e)) return null;
		let n = s.get(e);
		if (!n) return null;
		d.add(e);
		let r = (i.get(e) ?? []).map((e) => f(e, t + 1)).filter((e) => e !== null), a = r.length ? r.reduce((e, t) => e + t, 0) / r.length : u + n.height / 2;
		return r.length || (u += n.height + l), n.x = 120 + t * c, n.y = a - n.height / 2, a;
	};
	return o.forEach((e) => f(e, 0)), e.forEach((e) => {
		d.has(e.id) || f(e.id, 0);
	}), e.map((e) => s.get(e.id) ?? e);
}, bn = (e) => {
	if (typeof e != "string") return e;
	let t = e.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
	try {
		return JSON.parse(t);
	} catch {
		throw Error("AI_RESPONSE_NOT_JSON");
	}
}, xn = /* @__PURE__ */ new Set([
	"right",
	"left",
	"standard",
	"upward",
	"downward",
	"right-bottom-indented",
	"right-top-indented",
	"left-top-indented",
	"left-bottom-indented"
]), Sn = (e, t) => {
	if (!Z(e) || e.type !== "paragraph" || !Array.isArray(e.children) || e.children.length === 0) throw Error(`AI_NATIVE_TOPIC_INVALID:${t}`);
	return {
		type: "paragraph",
		children: e.children.map((e, n) => {
			if (!Z(e) || typeof e.text != "string") throw Error(`AI_NATIVE_TOPIC_INVALID:${t}.${n}`);
			let r = { text: $(e.text, 500) };
			return [
				"bold",
				"italic",
				"underline",
				"strikeThrough"
			].forEach((t) => {
				typeof e[t] == "boolean" && (r[t] = e[t]);
			}), typeof e.color == "string" && (r.color = mn(e.color, "#273142")), e["font-size"] !== void 0 && (r["font-size"] = String(Q(e["font-size"], 14, 10, 72))), r;
		})
	};
}, Cn = (e, t) => {
	if (!Array.isArray(e)) return [t];
	let n = e.filter((e) => Array.isArray(e) && e.length >= 2 && Number.isFinite(Number(e[0])) && Number.isFinite(Number(e[1]))).slice(0, 8).map((e) => [pn(Number(e[0]), -5e3, 5e3), pn(Number(e[1]), -5e3, 5e3)]);
	return n.length ? n : [t];
}, wn = (e, t, n, r, i, a) => {
	if (!Z(e) || a > 50) throw Error(`AI_NATIVE_ELEMENT_INVALID:${r}`);
	let o = $(e.id, 64);
	if (!/^[a-zA-Z0-9_-]+$/.test(o) || t.has(o)) throw Error(`AI_NATIVE_ID_INVALID:${r}`);
	let s = e.type;
	if (n && s !== "mind" && s !== "mindmap" || !n && s !== "mind_child") throw Error(`AI_NATIVE_TYPE_INVALID:${r}`);
	if (!Z(e.data)) throw Error(`AI_NATIVE_DATA_INVALID:${r}`);
	let c = e.children ?? [];
	if (!Array.isArray(c)) throw Error(`AI_NATIVE_CHILDREN_INVALID:${r}`);
	t.add(o);
	let l = {
		id: o,
		type: s,
		data: { topic: Sn(e.data.topic, `${r}.data.topic`) },
		children: c.map((e, n) => wn(e, t, !1, `${r}.children[${n}]`, i, a + 1))
	};
	return n ? (l.points = Cn(e.points, i), l.layout = xn.has(String(e.layout)) ? e.layout : "right") : xn.has(String(e.layout)) && (l.layout = e.layout), typeof e.rightNodeCount == "number" && (l.rightNodeCount = Math.max(0, Math.floor(e.rightNodeCount))), typeof e.manualWidth == "number" && (l.manualWidth = Q(e.manualWidth, 0, 40, 1200)), typeof e.isCollapsed == "boolean" && (l.isCollapsed = e.isCollapsed), (e.shape === "round-rectangle" || e.shape === "underline") && (l.shape = e.shape), (e.branchShape === "bight" || e.branchShape === "polyline") && (l.branchShape = e.branchShape), typeof e.fill == "string" && (l.fill = mn(e.fill, "#E8F1FF", !0)), typeof e.strokeColor == "string" && (l.strokeColor = mn(e.strokeColor, "#5B8FF9")), e.strokeWidth !== void 0 && (l.strokeWidth = Q(e.strokeWidth, 1.5, 0, 8)), e.strokeStyle !== void 0 && (l.strokeStyle = _n(e.strokeStyle)), typeof e.branchColor == "string" && (l.branchColor = mn(e.branchColor, "#5B8FF9")), e.branchWidth !== void 0 && (l.branchWidth = Q(e.branchWidth, 1.5, .5, 8)), l;
}, Tn = (e) => {
	if (!Array.isArray(e) || e.length === 0 || e.length > 20) throw Error("AI_NATIVE_SIZE_INVALID");
	let t = /* @__PURE__ */ new Set(), n = 0;
	return e.map((e, r) => {
		let i = t.size, a = wn(e, t, !0, `plaitValue[${r}]`, [120 + r * 360, 120], 0);
		if (n += t.size - i, n > 80) throw Error("AI_NATIVE_SIZE_INVALID");
		return a;
	});
};
function En(e) {
	let t = bn(e);
	if (Z(t)) {
		let e = Array.isArray(t.plaitValue) ? t.plaitValue : Array.isArray(t.elements) ? t.elements : null;
		if (e) return {
			kind: "native",
			elements: Tn(e)
		};
	}
	return {
		kind: "intermediate",
		document: Dn(t)
	};
}
function Dn(e) {
	let t = bn(e);
	if (!Z(t) || t.version !== 1) throw Error("AI_SCHEMA_VERSION_INVALID");
	let n = gn(t.diagramType);
	if (t.diagramType !== void 0 && !n) throw Error("AI_DIAGRAM_TYPE_INVALID");
	if (!Array.isArray(t.nodes) || !Array.isArray(t.edges)) throw Error("AI_SCHEMA_COLLECTION_INVALID");
	if (t.nodes.length === 0 || t.nodes.length > 80 || t.edges.length > 120) throw Error("AI_SCHEMA_SIZE_INVALID");
	let r = /* @__PURE__ */ new Set(), i = t.nodes.map((e, t) => {
		if (!Z(e)) throw Error(`AI_NODE_INVALID:${t}`);
		let n = $(e.id, 64);
		if (!/^[a-zA-Z0-9_-]+$/.test(n) || r.has(n)) throw Error(`AI_NODE_ID_INVALID:${t}`);
		r.add(n);
		let i = $(e.shape, 32);
		if (!un[i]) throw Error(`AI_NODE_SHAPE_INVALID:${i}`);
		let a = Z(e.style) ? e.style : {};
		return {
			id: n,
			shape: i,
			x: Q(e.x, 80 + t % 4 * 240, -5e3, 5e3),
			y: Q(e.y, 80 + Math.floor(t / 4) * 140, -5e3, 5e3),
			width: Q(e.width, 180, 40, 1200),
			height: Q(e.height, 64, 24, 800),
			text: $(e.text, 500),
			style: {
				fill: mn(a.fill, "#E8F1FF", !0),
				strokeColor: mn(a.strokeColor, "#5B8FF9"),
				strokeWidth: Q(a.strokeWidth, 1.5, 0, 8),
				strokeStyle: _n(a.strokeStyle),
				fontSize: Q(a.fontSize, 14, 10, 72),
				textColor: mn(a.textColor, "#273142")
			}
		};
	}), a = new Set(i.map((e) => e.id)), o = t.edges.map((e, t) => {
		if (!Z(e)) throw Error(`AI_EDGE_INVALID:${t}`);
		let n = $(e.id, 64);
		if (!/^[a-zA-Z0-9_-]+$/.test(n) || r.has(n)) throw Error(`AI_EDGE_ID_INVALID:${t}`);
		r.add(n);
		let i = $(e.source, 64), o = $(e.target, 64);
		if (!a.has(i) || !a.has(o) || i === o) throw Error(`AI_EDGE_REFERENCE_INVALID:${t}`);
		let s = Z(e.style) ? e.style : {}, c = s.lineType === "straight" || s.lineType === "curve" || s.lineType === "elbow" ? s.lineType : "elbow";
		return {
			id: n,
			source: i,
			target: o,
			sourceAnchor: hn(e.sourceAnchor),
			targetAnchor: hn(e.targetAnchor),
			label: $(e.label, 120),
			style: {
				lineType: c,
				strokeColor: mn(s.strokeColor, "#697586"),
				strokeWidth: Q(s.strokeWidth, 1.5, .5, 8),
				strokeStyle: _n(s.strokeStyle),
				endMarker: s.endMarker === "none" ? "none" : "arrow"
			}
		};
	}), s = yn(i, o);
	if (n && n !== "board") {
		let e = dn[n], t = s.find((t) => !e.has(t.shape));
		if (t) throw Error(`AI_DIAGRAM_SHAPE_MISMATCH:${n}:${t.shape}`);
	}
	return {
		version: 1,
		...n ? { diagramType: n } : {},
		title: $(t.title, 120) || void 0,
		nodes: s,
		edges: o
	};
}
var On = {
	top: [.5, 0],
	right: [1, .5],
	bottom: [.5, 1],
	left: [0, .5]
}, kn = (e, t) => {
	let n = [e.x + e.width / 2, e.y + e.height / 2], r = [t.x + t.width / 2, t.y + t.height / 2], i = r[0] - n[0], a = r[1] - n[1];
	return Math.abs(i) > Math.abs(a) ? i >= 0 ? ["right", "left"] : ["left", "right"] : a >= 0 ? ["bottom", "top"] : ["top", "bottom"];
}, An = (e) => [e.x + e.width / 2, e.y + e.height / 2], jn = (e, t) => {
	let n = An(e), r = An(t), i = r[0] - n[0], a = r[1] - n[1], o = i >= 0 ? "right" : "left", s = a >= 0 ? "bottom" : "top";
	return Math.abs(i) > Math.abs(a) ? [o, s] : [s, o];
}, Mn = (e, t, n) => {
	let [r, i] = An(n);
	switch (t) {
		case "top": return i <= e.y;
		case "right": return r >= e.x + e.width;
		case "bottom": return i >= e.y + e.height;
		case "left": return r <= e.x;
	}
}, Nn = (e, t, n, r, i) => {
	let a = [
		n,
		r,
		...jn(e, t),
		"top",
		"right",
		"bottom",
		"left"
	].filter((n, r, i) => !!n && i.indexOf(n) === r && Mn(e, n, t));
	return a.find((e) => !i.has(e)) ?? a[0] ?? r;
}, Pn = (e) => {
	let t = new Map(e.nodes.map((e) => [e.id, e])), n = /* @__PURE__ */ new Map(), r = /* @__PURE__ */ new Map(), i = /* @__PURE__ */ new Map();
	return e.edges.forEach((e) => {
		let a = t.get(e.source), o = t.get(e.target);
		if (!a || !o) return;
		let s = kn(a, o), c = n.get(a.id) ?? /* @__PURE__ */ new Set(), l = r.get(o.id) ?? /* @__PURE__ */ new Set(), u = Nn(a, o, e.sourceAnchor, s[0], c), d = Nn(o, a, e.targetAnchor, s[1], l);
		c.add(u), l.add(d), n.set(a.id, c), r.set(o.id, l), i.set(e.id, [u, d]);
	}), i;
}, Fn = (e, t) => {
	switch (t) {
		case "top": return [e.x + e.width / 2, e.y];
		case "right": return [e.x + e.width, e.y + e.height / 2];
		case "bottom": return [e.x + e.width / 2, e.y + e.height];
		case "left": return [e.x, e.y + e.height / 2];
	}
}, In = (e) => {
	if (!e || typeof e != "object") return "";
	let t = e;
	return typeof t.text == "string" ? t.text : Array.isArray(t.children) ? t.children.map(In).join("") : "";
}, Ln = (e) => {
	if (!e || typeof e != "object") return;
	let t = e;
	if (typeof t.text == "string") return t;
	if (Array.isArray(t.children)) for (let e of t.children) {
		let t = Ln(e);
		if (t) return t;
	}
}, Rn = (e) => e.text ? In(e.text) : Array.isArray(e.cells) ? e.cells.map((e) => In(e.text)).filter(Boolean).join("\n") : Array.isArray(e.texts) ? e.texts.map((e) => In(e.text)).filter(Boolean).join("\n") : "", zn = (e) => {
	let t = Ln(e.text ?? e.cells?.find((e) => e.text)?.text ?? e.texts?.find((e) => e.text)?.text), n = Number(t?.["font-size"]);
	return {
		fontSize: Number.isFinite(n) ? pn(n, 10, 72) : 14,
		textColor: typeof t?.color == "string" && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color.toUpperCase() : "#273142"
	};
}, Bn = (e) => {
	if (!Array.isArray(e) || e.length < 2) return null;
	let t = e.filter((e) => Array.isArray(e) && e.length >= 2 && Number.isFinite(e[0]) && Number.isFinite(e[1]));
	if (!t.length) return null;
	let n = t.map((e) => e[0]), r = t.map((e) => e[1]), i = Math.min(...n), a = Math.max(...n), o = Math.min(...r), s = Math.max(...r);
	return {
		x: i,
		y: o,
		width: Math.max(40, a - i),
		height: Math.max(24, s - o)
	};
}, Vn = (e) => {
	if (!(!Array.isArray(e) || e.length < 2 || !Number.isFinite(e[0]) || !Number.isFinite(e[1]))) return Object.entries(On).reduce((t, n) => {
		let r = Math.abs(n[1][0] - e[0]) + Math.abs(n[1][1] - e[1]);
		return r < t.distance ? {
			anchor: n[0],
			distance: r
		} : t;
	}, {
		anchor: "top",
		distance: 1e400
	}).anchor;
};
function Hn(e) {
	let t = [], n = /* @__PURE__ */ new Set();
	for (let r of e.children) {
		if (t.length >= 80) break;
		let e = r;
		if (e.type !== "geometry") continue;
		let i = fn.get(e.shape), a = Bn(e.points);
		if (!i || !a || !/^[a-zA-Z0-9_-]+$/.test(e.id)) continue;
		let o = zn(e);
		t.push({
			id: e.id,
			shape: i,
			...a,
			text: Rn(e).slice(0, 500),
			style: {
				fill: e.fill === "transparent" || /^#[0-9a-f]{6}$/i.test(e.fill) ? e.fill : "#E8F1FF",
				strokeColor: /^#[0-9a-f]{6}$/i.test(e.strokeColor) ? e.strokeColor : "#5B8FF9",
				strokeWidth: Q(e.strokeWidth, 1.5, 0, 8),
				strokeStyle: _n(e.strokeStyle),
				...o
			}
		}), n.add(e.id);
	}
	let r = [];
	for (let t of e.children) {
		if (r.length >= 120) break;
		let e = t;
		if (e.type !== "arrow-line" || !n.has(e.source?.boundId) || !n.has(e.target?.boundId)) continue;
		let i = e.shape === j.straight || e.shape === j.curve ? e.shape : j.elbow, a = Array.isArray(e.texts) ? e.texts.map((e) => In(e.text)).join("") : "";
		r.push({
			id: typeof e.id == "string" && /^[a-zA-Z0-9_-]+$/.test(e.id) ? e.id : `edge_${r.length + 1}`,
			source: e.source.boundId,
			target: e.target.boundId,
			sourceAnchor: Vn(e.source.connection),
			targetAnchor: Vn(e.target.connection),
			label: a.slice(0, 120),
			style: {
				lineType: i,
				strokeColor: /^#[0-9a-f]{6}$/i.test(e.strokeColor) ? e.strokeColor : "#697586",
				strokeWidth: Q(e.strokeWidth, 1.5, .5, 8),
				strokeStyle: _n(e.strokeStyle),
				endMarker: e.target.marker === A.none ? "none" : "arrow"
			}
		});
	}
	return {
		version: 1,
		nodes: t,
		edges: r
	};
}
var Un = (e) => e.type === "mind" || e.type === "mindmap", Wn = (e) => {
	let t = 0, n = (e) => {
		t += 1, Array.isArray(e.children) && e.children.forEach(n);
	};
	return e.forEach((e) => n(e)), t;
};
function Gn(e) {
	let t = e.children.filter(Un);
	return t.length ? { plaitValue: t.map((e) => JSON.parse(JSON.stringify(e))) } : Hn(e);
}
function Kn(e) {
	return "plaitValue" in e ? Wn(e.plaitValue) : e.nodes.length;
}
var qn = 20, Jn = 8e3;
function Yn({ description: e, history: t, currentBoard: n, mode: r }) {
	let i = [], a = 0;
	for (let e = t.length - 1; e >= 0 && i.length < qn; --e) {
		let n = t[e].trim();
		if (n) {
			if (a + n.length > Jn) break;
			i.unshift(n), a += n.length;
		}
	}
	let o = i.length ? i.map((e, t) => `${t + 1}. ${e}`).join("\n") : "无，这是本轮会话的第一次提问。", s = JSON.stringify(n), c = Kn(n), l = r === "append" ? [
		"本轮模式：添加独立图到当前画布。",
		"当前画布 JSON 仅用于理解已有内容和避免语义重复。",
		"只返回本轮需要新增的完整图表；普通图表返回新增节点与连线，思维导图返回完整的新增 plaitValue 根节点。"
	] : c ? [
		"本轮模式：继续修改当前画布。",
		"必须以当前画布 JSON 为基础完成最新需求。",
		"返回修改后的完整画布 JSON；保留未要求删除的节点、连线及其 ID。"
	] : ["本轮模式：从空画布开始生成。", "请根据最新需求返回一份完整的新画布 JSON。"];
	return [
		"下面是本轮 AI 画板会话上下文。",
		"",
		"用户历史需求（仅记录成功生成后的提问，按时间顺序）：",
		o,
		"",
		"当前画布的最新 JSON（这是唯一一份画布 JSON，已包含用户手工修改）：",
		s,
		"",
		"最新用户需求：",
		e.trim(),
		"",
		...l,
		"严格按照 system message 中的画板格式规范输出，只输出 JSON。"
	].join("\n");
}
function Xn(e, t) {
	let n = [], r = Pn(e), i = /* @__PURE__ */ new Map();
	return e.nodes.forEach((e) => {
		let r = e.shape === "text", a = [[e.x, e.y], [e.x + e.width, e.y + e.height]], o = {
			"font-size": String(e.style.fontSize),
			color: e.style.textColor
		}, s = e.shape === "class" || e.shape === "interface", c = t && s ? te(t, a, un[e.shape]) : ne(un[e.shape], a, e.text, {
			fill: r ? "transparent" : e.style.fill,
			strokeColor: r ? "transparent" : e.style.strokeColor,
			strokeWidth: r ? 0 : e.style.strokeWidth
		}, o);
		if (t && s && "cells" in c) {
			let t = e.text.split("\n");
			c.cells = c.cells.map((n, r) => {
				let i = r === 0 ? t[0] || e.text : r === 1 ? t.slice(1).join("\n") : "";
				return {
					...n,
					text: E(i, r === 0 ? C.center : C.left, o)
				};
			}), c.fill = e.style.fill, c.strokeColor = e.style.strokeColor, c.strokeWidth = e.style.strokeWidth;
		}
		c.strokeStyle = e.style.strokeStyle, n.push(c), i.set(e.id, {
			source: e,
			element: c
		});
	}), e.edges.forEach((e) => {
		let t = i.get(e.source), a = i.get(e.target);
		if (!t || !a) return;
		let o = kn(t.source, a.source), [s, c] = r.get(e.id) ?? o, l = e.style.lineType === "straight" ? j.straight : e.style.lineType === "curve" ? j.curve : j.elbow, u = I(l, [Fn(t.source, s), Fn(a.source, c)], {
			boundId: t.element.id,
			connection: On[s],
			marker: A.none
		}, {
			boundId: a.element.id,
			connection: On[c],
			marker: e.style.endMarker === "none" ? A.none : A.arrow
		}, e.label ? [{
			text: E(e.label),
			position: .5
		}] : void 0, {
			strokeColor: e.style.strokeColor,
			strokeWidth: e.style.strokeWidth
		});
		u.strokeStyle = e.style.strokeStyle, n.push(u);
	}), n;
}
// src/cards/DrawingBoard/LakexAIBoardAssistant.tsx
var Zn = {
	"zh-CN": {
		tooltip: "AI 画板助手",
		title: "AI 画板助手",
		description: "描述你想生成的图，AI 会创建可继续编辑的图形和连线。",
		placeholder: "例如：生成一个用户登录流程图，包含输入账号、校验密码、登录成功和失败重试，并标注判断分支。",
		replace: "替换当前画布",
		modify: "继续修改当前画布",
		append: "添加到当前画布",
		cancel: "取消",
		cancelGenerating: "取消生成",
		generate: "生成",
		generating: "正在生成…",
		shortcut: "⌘/Ctrl + Enter 生成",
		missing: "尚未配置 AI 服务。请通过 config.drawingBoardAI.generate 注入项目的模型调用。",
		empty: "请先输入图的详细描述。",
		invalid: "AI 返回的数据不符合画板 JSON 规范，请重试或让模型减少图形数量。",
		failed: "生成失败，请检查 AI 服务后重试。",
		success: "AI 图形已生成",
		memory: (e) => `已记忆 ${e} 条历史需求`,
		boardContext: (e) => e ? `将基于当前画布的 ${e} 个图形继续生成` : "当前为空画布",
		resetMemory: "新对话"
	},
	"en-US": {
		tooltip: "AI board assistant",
		title: "AI board assistant",
		description: "Describe a diagram and AI will create editable shapes and connectors.",
		placeholder: "For example: Create a user login flowchart with credentials, password validation, success, and retry branches.",
		replace: "Replace canvas",
		modify: "Continue editing canvas",
		append: "Add to canvas",
		cancel: "Cancel",
		cancelGenerating: "Cancel generation",
		generate: "Generate",
		generating: "Generating…",
		shortcut: "⌘/Ctrl + Enter to generate",
		missing: "AI is not configured. Provide config.drawingBoardAI.generate from your application.",
		empty: "Describe the diagram first.",
		invalid: "The AI response does not match the board JSON specification. Please try again.",
		failed: "Generation failed. Check the AI service and try again.",
		success: "AI diagram generated",
		memory: (e) => `${e} remembered request${e === 1 ? "" : "s"}`,
		boardContext: (e) => e ? `Continue from ${e} current canvas shape${e === 1 ? "" : "s"}` : "The current canvas is empty",
		resetMemory: "New conversation"
	}
};
function Qn({ ai: t, board: n, locale: r, dark: i, toolbarHost: a, overlayHost: o, onOpen: s, onApply: c }) {
	let l = Zn[r], [u, d] = e.useState(!1), [f, p] = e.useState(""), [m, h] = e.useState("replace"), [g, _] = e.useState(!1), [v, y] = e.useState(""), [b, x] = e.useState(null), [S, C] = e.useState([]), w = e.useRef(null), T = e.useRef(null), E = e.useRef(0), D = e.useRef(null), O = e.useCallback((e) => {
		D.current !== null && window.clearTimeout(D.current), x(e), D.current = window.setTimeout(() => {
			x(null), D.current = null;
		}, 3200);
	}, []), k = e.useCallback(() => {
		E.current += 1, T.current?.controller.abort(), T.current = null, _(!1), d(!1), y("");
	}, []);
	e.useEffect(() => () => {
		T.current?.controller.abort(), D.current !== null && window.clearTimeout(D.current);
	}, []), e.useEffect(() => {
		if (!u) return;
		let e = window.requestAnimationFrame(() => w.current?.focus()), t = (e) => {
			e.key === "Escape" && k();
		};
		return document.addEventListener("keydown", t, !0), () => {
			window.cancelAnimationFrame(e), document.removeEventListener("keydown", t, !0);
		};
	}, [k, u]);
	let A = e.useCallback(async () => {
		let e = f.trim();
		if (!e) {
			y(l.empty), w.current?.focus();
			return;
		}
		if (!t) {
			y(l.missing);
			return;
		}
		if (!n) {
			y(l.failed);
			return;
		}
		_(!0), y("");
		let i = new AbortController(), a = ++E.current;
		T.current?.controller.abort(), T.current = {
			id: a,
			controller: i
		};
		try {
			let o = Gn(n), s = Yn({
				description: e,
				history: S,
				currentBoard: o,
				mode: m
			}), u = await t.generate({
				description: e,
				systemPrompt: ln,
				contextPrompt: s,
				history: S,
				currentBoard: o,
				locale: r,
				signal: i.signal
			});
			if (i.signal.aborted || T.current?.id !== a) return;
			let f = En(u);
			c(f.kind === "native" ? f.elements : Xn(f.document, n), m), C((t) => [...t, e].slice(-20)), d(!1), p(""), O({
				type: "success",
				message: l.success
			});
		} catch (e) {
			if (i.signal.aborted || T.current?.id !== a) return;
			let t = e instanceof Error ? e.message : "", n = t.startsWith("AI_") || t.includes("JSON") ? l.invalid : t || l.failed;
			y(n), O({
				type: "error",
				message: n
			});
		} finally {
			T.current?.id === a && (T.current = null, _(!1));
		}
	}, [
		t,
		n,
		f,
		S,
		r,
		m,
		c,
		O,
		l
	]), j = n ? Kn(Gn(n)) : 0, M = a ? U(/* @__PURE__ */ V("div", {
		className: "lakex-ai-board-trigger-wrap",
		children: /* @__PURE__ */ V("button", {
			type: "button",
			className: "lakex-ai-board-trigger",
			title: l.tooltip,
			"data-tooltip": l.tooltip,
			"aria-label": l.tooltip,
			"aria-expanded": u,
			onClick: () => {
				s?.(), y(""), j === 0 && S.length && C([]), d(!0);
			},
			children: /* @__PURE__ */ V("svg", {
				"aria-hidden": "true",
				viewBox: "0 0 24 24",
				children: /* @__PURE__ */ V("use", {
					href: `#icon-ai-board-${i ? "dark" : "default"}`,
					xlinkHref: `#icon-ai-board-${i ? "dark" : "default"}`
				})
			})
		})
	}), a) : null, N = u && o ? U(/* @__PURE__ */ V("div", {
		className: "lakex-ai-board-overlay",
		role: "presentation",
		onPointerDown: (e) => {
			e.stopPropagation(), e.target === e.currentTarget && k();
		},
		children: /* @__PURE__ */ H("section", {
			className: "lakex-ai-board-dialog",
			role: "dialog",
			"aria-modal": "true",
			"aria-labelledby": "lakex-ai-board-title",
			children: [
				/* @__PURE__ */ H("header", {
					className: "lakex-ai-board-dialog__header",
					children: [/* @__PURE__ */ H("div", { children: [/* @__PURE__ */ V("h3", {
						id: "lakex-ai-board-title",
						children: l.title
					}), /* @__PURE__ */ V("p", { children: l.description })] }), /* @__PURE__ */ V("button", {
						type: "button",
						className: "lakex-ai-board-dialog__close",
						"aria-label": l.cancel,
						onClick: k,
						children: "×"
					})]
				}),
				/* @__PURE__ */ V("textarea", {
					ref: w,
					value: f,
					maxLength: 4e3,
					placeholder: l.placeholder,
					disabled: g,
					onChange: (e) => {
						p(e.target.value), v && y("");
					},
					onKeyDown: (e) => {
						e.stopPropagation(), e.key === "Enter" && (e.metaKey || e.ctrlKey) && (e.preventDefault(), A());
					}
				}),
				/* @__PURE__ */ H("div", {
					className: "lakex-ai-board-dialog__options",
					children: [/* @__PURE__ */ H("label", { children: [/* @__PURE__ */ V("input", {
						type: "radio",
						name: "lakex-ai-board-mode",
						value: "replace",
						checked: m === "replace",
						disabled: g,
						onChange: () => h("replace")
					}), j ? l.modify : l.replace] }), /* @__PURE__ */ H("label", { children: [/* @__PURE__ */ V("input", {
						type: "radio",
						name: "lakex-ai-board-mode",
						value: "append",
						checked: m === "append",
						disabled: g,
						onChange: () => h("append")
					}), l.append] })]
				}),
				/* @__PURE__ */ H("div", {
					className: "lakex-ai-board-dialog__memory",
					children: [/* @__PURE__ */ H("div", { children: [/* @__PURE__ */ V("span", { children: l.memory(S.length) }), /* @__PURE__ */ V("span", { children: l.boardContext(j) })] }), /* @__PURE__ */ V("button", {
						type: "button",
						disabled: g || S.length === 0,
						onClick: () => C([]),
						children: l.resetMemory
					})]
				}),
				!t && /* @__PURE__ */ V("p", {
					className: "lakex-ai-board-dialog__notice",
					children: l.missing
				}),
				v && /* @__PURE__ */ V("p", {
					className: "lakex-ai-board-dialog__error",
					role: "alert",
					children: v
				}),
				/* @__PURE__ */ H("footer", {
					className: "lakex-ai-board-dialog__footer",
					children: [/* @__PURE__ */ V("span", { children: l.shortcut }), /* @__PURE__ */ H("div", { children: [/* @__PURE__ */ V("button", {
						type: "button",
						onClick: k,
						children: g ? l.cancelGenerating : l.cancel
					}), /* @__PURE__ */ V("button", {
						type: "button",
						className: "lakex-ai-board-dialog__generate",
						disabled: g || !f.trim() || !t,
						onClick: () => void A(),
						children: g ? l.generating : l.generate
					})] })]
				})
			]
		})
	}), o) : null, P = b && o ? U(/* @__PURE__ */ H("div", {
		className: "lakex-ai-board-toast",
		"data-type": b.type,
		role: b.type === "error" ? "alert" : "status",
		children: [/* @__PURE__ */ V("span", {
			"aria-hidden": "true",
			children: b.type === "success" ? "✓" : "!"
		}), b.message]
	}), o) : null;
	return /* @__PURE__ */ H(B, { children: [
		M,
		N,
		P
	] });
}
// src/cards/DrawingBoard/LakexQuickShapePicker.tsx
var $n = 248, er = 320, tr = 8, nr = [
	"basic",
	"flowchart",
	"smart"
];
function rr({ locale: t, anchor: n, recent: r, sourceShape: i, onPick: a, onClose: o }) {
	let s = t === "zh-CN", c = e.useRef(null), [l, u] = e.useState(null);
	e.useLayoutEffect(() => {
		let e = c.current;
		if (!e) return;
		let t = Math.min(e.offsetHeight, er), r = Math.min(Math.max(tr, n.x + tr), window.innerWidth - $n - tr), i = Math.min(Math.max(tr, n.y), Math.max(tr, window.innerHeight - t - tr));
		u({
			left: r,
			top: i
		});
	}, [n.x, n.y]), e.useEffect(() => {
		let e = (e) => {
			let t = e.target;
			c.current?.contains(t) || o();
		}, t = (e) => {
			e.key === "Escape" && o();
		};
		return document.addEventListener("pointerdown", e, !0), document.addEventListener("keydown", t), () => {
			document.removeEventListener("pointerdown", e, !0), document.removeEventListener("keydown", t);
		};
	}, [o]);
	let d = [...i ? [i] : [], ...r.filter((e) => e !== i)].slice(0, 7).map((e) => {
		for (let t of st) {
			let n = t.shapes.find((t) => t.pointer === e);
			if (n) return n;
		}
		return null;
	}).filter((e) => e !== null).slice(0, 7), f = (e, t) => {
		let n = s ? e.zh : e.en;
		return /* @__PURE__ */ V("button", {
			type: "button",
			className: "lakex-quick-shape__item",
			title: n,
			"aria-label": n,
			onPointerDown: (e) => e.stopPropagation(),
			onClick: () => a(e.pointer),
			children: /* @__PURE__ */ V(ct, { pointer: e.pointer })
		}, t);
	};
	return U(/* @__PURE__ */ H("div", {
		ref: c,
		className: "lakex-quick-shape",
		"data-lakex-quick-shape": !0,
		role: "dialog",
		"aria-label": s ? "选择图形" : "Choose shape",
		style: {
			left: l?.left ?? n.x,
			top: l?.top ?? n.y,
			width: $n,
			maxHeight: er,
			visibility: l ? "visible" : "hidden"
		},
		onPointerDown: (e) => e.stopPropagation(),
		children: [d.length > 0 && /* @__PURE__ */ H("section", {
			className: "lakex-quick-shape__section",
			children: [/* @__PURE__ */ V("div", {
				className: "lakex-quick-shape__title",
				children: s ? "最近使用" : "Recently used"
			}), /* @__PURE__ */ V("div", {
				className: "lakex-quick-shape__grid",
				children: d.map((e, t) => f(e, `recent-${e.pointer}-${t}`))
			})]
		}), nr.map((e) => {
			let t = st.find((t) => t.key === e);
			return t ? /* @__PURE__ */ H("section", {
				className: "lakex-quick-shape__section",
				children: [/* @__PURE__ */ V("div", {
					className: "lakex-quick-shape__title",
					children: s ? t.zh : t.en
				}), /* @__PURE__ */ V("div", {
					className: "lakex-quick-shape__grid",
					children: t.shapes.map((e, n) => f(e, `${t.key}-${e.pointer}-${n}`))
				})]
			}, t.key) : null;
		})]
	}), document.body);
}
// src/cards/DrawingBoard/DrawnixBoardCore.tsx
var ir = "lake-notes-v3.board-recent-shapes", ar = 7, or = ".draw-toolbar, .lakex-shape-catalog, .lakex-material-library, .lakex-drawnix-export, [data-lakex-quick-shape], [data-lakex-ai-board]";
function sr() {
	try {
		let e = JSON.parse(window.localStorage.getItem(ir) || "[]");
		return Array.isArray(e) ? e.filter((e) => typeof e == "string").slice(0, ar) : [];
	} catch {
		return [];
	}
}
function cr(e) {
	try {
		window.localStorage.setItem(ir, JSON.stringify(e));
	} catch {}
}
var lr = (e) => {
	let t = [], n = (e) => {
		e.points?.forEach((e) => {
			Number.isFinite(e[0]) && Number.isFinite(e[1]) && t.push(e);
		}), e.children?.forEach(n);
	};
	if (e.forEach((e) => n(e)), !t.length) return null;
	let r = t.map((e) => e[0]), i = t.map((e) => e[1]), a = Math.min(...r), o = Math.max(...r), s = Math.min(...i), c = Math.max(...i);
	return {
		x: a,
		y: s,
		width: o - a,
		height: c - s
	};
}, ur = (e, t, n) => {
	let r = e, i = { ...r };
	return r.points && (i.points = r.points.map(([e, r]) => [e + t, r + n])), r.children && (i.children = r.children.map((e) => ur(e, t, n))), i;
}, dr = (e, t) => {
	if (!e.children.length) return t;
	let n = lr(t);
	if (!n) return t;
	let r = null;
	try {
		r = _(e, e.children, !0);
	} catch {
		r = lr(e.children);
	}
	if (!r || !r.width && !r.height) return t;
	let i = r.x + r.width + 120 - n.x, a = r.y + r.height / 2 - (n.y + n.height / 2);
	return t.map((e) => ur(e, i, a));
}, fr = (e, t, n) => {
	let r = I(j.straight, [t, n], { marker: A.none }, { marker: A.arrow });
	u.insertNode(e, r, [e.children.length]);
}, pr = {
	top: [.5, 0],
	right: [1, .5],
	bottom: [.5, 1],
	left: [0, .5]
}, mr = (e, t) => {
	let [n, r] = e.points;
	switch (t) {
		case "top": return [(n[0] + r[0]) / 2, n[1]];
		case "right": return [r[0], (n[1] + r[1]) / 2];
		case "bottom": return [(n[0] + r[0]) / 2, r[1]];
		case "left": return [n[0], (n[1] + r[1]) / 2];
	}
}, hr = (e, t, n, r, i) => {
	let a = I(j.straight, [mr(t, r), mr(n, i)], {
		boundId: t.id,
		connection: pr[r],
		marker: A.none
	}, {
		boundId: n.id,
		connection: pr[i],
		marker: A.arrow
	});
	u.insertNode(e, a, [e.children.length]);
}, gr = .8, _r = (e, t) => [t[0] + (e[0] - t[0]) * gr, t[1] + (e[1] - t[1]) * gr], vr = (e, t, n, r) => {
	let i = te(e, t, n), a = E(r, C.center, { "font-size": "12" }), o;
	if ("cells" in i && Array.isArray(i.cells) && i.cells[0]) {
		let e = i.cells.map((e, t) => t === 0 ? {
			...e,
			text: a
		} : e);
		o = {
			...i,
			cells: e
		};
	} else if ("texts" in i && Array.isArray(i.texts)) {
		let e = i.texts.map((e, t) => t === 0 ? {
			...e,
			text: a
		} : e);
		o = {
			...i,
			texts: e
		};
	} else o = {
		...i,
		text: a
	};
	return u.insertNode(e, o, [e.children.length]), o;
}, yr = (e, t, n) => {
	let r = n === "zh-CN";
	if (t === "flowchart") {
		let t = (e) => _r(e, [540, 370]), n = vr(e, [t([460, 120]), t([620, 180])], P.terminal, r ? "开始" : "Start"), i = vr(e, [t([460, 250]), t([620, 320])], P.process, r ? "处理" : "Process"), a = vr(e, [t([460, 390]), t([620, 490])], P.decision, r ? "判断" : "Decision"), o = vr(e, [t([460, 560]), t([620, 620])], P.terminal, r ? "结束" : "End");
		hr(e, n, i, "bottom", "top"), hr(e, i, a, "bottom", "top"), hr(e, a, o, "bottom", "top");
	} else if (t === "uml") {
		let t = (e) => _r(e, [625, 315]), n = vr(e, [t([230, 245]), t([350, 365])], F.actor, r ? "用户" : "User"), i = vr(e, [t([470, 260]), t([670, 350])], F.useCase, r ? "提交申请" : "Submit request"), a = vr(e, [t([790, 205]), t([1020, 405])], F.class, r ? "申请服务" : "Request service");
		hr(e, n, i, "right", "left"), hr(e, i, a, "right", "left");
	} else if (t === "mindmap") {
		let t = oe(e, [600, 320]);
		R.insertMind(e, t);
	}
};
function br(t) {
	let [n, r] = e.useState(() => typeof window < "u" && window.matchMedia("(prefers-color-scheme: dark)").matches);
	return e.useEffect(() => {
		if (!t || typeof window > "u") return;
		let e = window.matchMedia("(prefers-color-scheme: dark)"), n = () => r(e.matches);
		return n(), e.addEventListener?.("change", n), () => e.removeEventListener?.("change", n);
	}, [t]), n;
}
function xr(t) {
	let n = () => typeof document < "u" && document.documentElement.dataset.theme === "dark", [r, i] = e.useState(n);
	return e.useEffect(() => {
		if (!t || typeof document > "u") return;
		let e = () => i(n());
		e();
		let r = new MutationObserver(e);
		return r.observe(document.documentElement, {
			attributes: !0,
			attributeFilter: ["data-theme"]
		}), () => r.disconnect();
	}, [t]), r;
}
function Sr({ value: n, readOnly: r, locale: o, theme: d, ai: m, onChange: h, onViewportPersist: g, fitOnInit: _, materialStorage: y }) {
	let C = e.useRef(null), T = e.useRef(null), E = e.useRef(null), A = e.useRef(!1), [j, P] = e.useState(null);
	e.useEffect(() => {
		if (!j || r) return;
		let e = window.setTimeout(() => {
			try {
				$e(j);
			} catch (e) {
				console.warn("[lakex] mind marker emoji migration failed", e);
			}
		}, 250);
		return () => window.clearTimeout(e);
	}, [j, r]), e.useEffect(() => {
		j && (j.options.readonly = !!r);
	}, [j, r]);
	let [F, I] = e.useState(!1), [te, ne] = e.useState(null), [L, z] = e.useState(!1), [ae, oe] = e.useState(null), [ce, le] = e.useState(() => sr()), ue = e.useRef(null);
	e.useEffect(() => {
		if (!j || r) return;
		let e = (e) => e instanceof Element && !!e.closest(or), t = (t) => {
			t.button !== 0 || e(t.target) ? ue.current = null : ue.current = {
				ids: new Set(j.children.map((e) => e.id)),
				selectionMode: a.getPointer(j) === c.selection
			};
		}, n = (t) => {
			let n = ue.current;
			ue.current = null, n?.selectionMode && !e(t.target) && window.setTimeout(() => {
				let e = T.current;
				if (!e || e !== j) return;
				let r = e.children.filter((e) => {
					let t = e;
					return !n.ids.has(t.id) && ee.isGeometry(t) && !ee.isText(t);
				});
				r.length === 1 && oe({
					x: t.clientX,
					y: t.clientY,
					elementId: r[0].id
				});
			}, 0);
		};
		return document.addEventListener("pointerdown", t, !0), document.addEventListener("pointerup", n, !0), () => {
			document.removeEventListener("pointerdown", t, !0), document.removeEventListener("pointerup", n, !0);
		};
	}, [j, r]), e.useEffect(() => {
		if (j && !r) return ie(j, {
			hoverPreview: !1,
			requestShapeChoice: (e) => {
				oe({
					x: e.clientX,
					y: e.clientY,
					commit: (t) => e.commit(t),
					sourceShape: e.shapeElement.shape
				});
			}
		}), () => ie(j, null);
	}, [j, r]);
	let de = e.useCallback((e) => {
		le((t) => {
			let n = [e, ...t.filter((t) => t !== e)].slice(0, ar);
			return cr(n), n;
		});
	}, []), U = e.useCallback((e) => {
		let t = ae;
		if (oe(null), !t) return;
		let n = e;
		if (t.commit) t.commit(n);
		else if (t.elementId) {
			let e = T.current;
			if (e) {
				let r = e.children.find((e) => e.id === t.elementId);
				r && (p(e), f(e, r), N.switchGeometryShape(e, n), re(e, n));
			}
		}
		de(e);
	}, [ae, de]), me = e.useCallback(() => {
		oe(null);
	}, []), _e = e.useRef(!1), ve = e.useRef(null), ye = e.useRef(0), be = e.useRef(null), xe = e.useRef(null), Se = e.useRef(null), Ce = e.useRef(null), we = br(d === "system"), Te = xr(d === "host"), Ee = d === "dark" || d === "system" && we || d === "host" && Te, W = Ee ? l.dark : l.default, De = o === "zh-CN" ? "zh" : "en";
	e.useEffect(() => () => {
		Se.current?.(), Se.current = null;
	}, []);
	let Oe = e.useRef(W);
	e.useEffect(() => {
		Oe.current !== W && (Oe.current = W, T.current && i.updateThemeColor(T.current, W));
	}, [W]), e.useEffect(() => {
		if (!j || r || typeof window > "u") return;
		let e = (e) => {
			let t = C.current, n = e.composedPath();
			t && n.some((e) => e instanceof Node && t.contains(e)) ? A.current = !0 : n.some((e) => e instanceof Element && !!e.closest(".plait-board-attached")) || (A.current = !1);
		}, t = (e) => {
			if (e.key !== "Delete" && e.key !== "Backspace" || document.querySelector(".lakex-mind-marker-edit") || !A.current && !a.isFocus(j)) return;
			let t = e.target instanceof Element ? e.target : null, n = C.current, r = t?.closest("input, textarea, select, [contenteditable=\"true\"]");
			t?.matches("input, textarea, select") || r && n?.contains(r) || (e.preventDefault(), e.stopImmediatePropagation(), j.globalKeyDown(e), j.keyDown(e));
		};
		return window.addEventListener("pointerdown", e, !0), window.addEventListener("keydown", t, !0), () => {
			window.removeEventListener("pointerdown", e, !0), window.removeEventListener("keydown", t, !0), A.current = !1;
		};
	}, [j, r]), e.useEffect(() => {
		F && document.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape",
			bubbles: !0
		}));
	}, [F]);
	let ke = n?.plaitValue || [], G = JSON.stringify(ke), [Ae, je] = e.useState(ke), Me = e.useRef(G), Ne = e.useRef(/* @__PURE__ */ new Set()), Pe = n?.plaitViewport;
	e.useEffect(() => {
		G !== Me.current && (Ne.current.delete(G) || (Me.current = G, je(ke)));
	}, [ke, G]), e.useEffect(() => {
		if (!j) return;
		let e = C.current;
		if (!e) return;
		let t = window.requestAnimationFrame(() => he(j, e));
		return () => window.cancelAnimationFrame(t);
	}, [j, Ae]), e.useEffect(() => {
		if (!j) return;
		let e = C.current;
		if (e) return ge(j, e);
	}, [j]);
	let K = e.useCallback((e) => {
		if (!h || typeof window > "u") return;
		ve.current !== null && window.clearTimeout(ve.current);
		let t = ++ye.current;
		ve.current = window.setTimeout(() => {
			S(e, { padding: 16 }).then((e) => {
				t === ye.current && e && h({ previewImage: e });
			}).catch(() => {});
		}, 250);
	}, [h]);
	e.useEffect(() => () => {
		ve.current !== null && window.clearTimeout(ve.current), be.current !== null && window.cancelAnimationFrame(be.current), xe.current !== null && window.cancelAnimationFrame(xe.current);
	}, []);
	let Fe = (e) => {
		_e.current || (_e.current = !0, window.setTimeout(() => {
			_e.current = !1;
			for (let t of e.children) {
				let n = t;
				n.shape === M.text && n.autoSize !== !0 && u.setNode(e, { autoSize: !0 }, a.findPath(e, t));
			}
		}, 0));
	}, Ie = e.useCallback(() => {
		let e = T.current;
		e && typeof window < "u" && window.setTimeout(() => {
			window.requestAnimationFrame(() => {
				let t = C.current?.querySelector(".popup-font-size__input"), n = Number(t?.value);
				!Number.isFinite(n) || n <= 0 || (b(e).forEach((t) => {
					let r = D(t);
					if (!r.length) return;
					let i = t.data?.topic ?? t.text, a = i ? fe.getMarksByElement(i) : {}, o = 14;
					try {
						o = se(t) ?? o;
					} catch {}
					Number(a["font-size"] ?? o) !== n && pe.setFontSize(e, String(n), o, r);
				}), window.requestAnimationFrame(() => {
					b(e).forEach((e) => {
						O(e).forEach((e) => e.updateRectangle());
					});
				}));
			});
		}, 0);
	}, []);
	e.useEffect(() => {
		if (!j) return;
		let e = (e) => {
			let t = C.current, n = e instanceof Element ? e : null;
			return !t || !n || !t.contains(n) ? !1 : !!n?.closest(".popup-font-size, .popup-font-size__stepper-button");
		}, t = (t) => {
			e(t.target) && Ie();
		}, n = (t) => {
			e(t.target) && Ie();
		}, r = (t) => {
			t.key === "Enter" && e(t.target) && Ie();
		};
		return document.addEventListener("pointerup", t, !0), document.addEventListener("blur", n, !0), document.addEventListener("keydown", r, !0), () => {
			document.removeEventListener("pointerup", t, !0), document.removeEventListener("blur", n, !0), document.removeEventListener("keydown", r, !0);
		};
	}, [j, Ie]);
	let Le = (e) => {
		let t = (e instanceof Element ? e : null)?.closest(".draw-toolbar [title]");
		return t?.getAttribute("title") === "形状" || t?.getAttribute("title") === "Shape";
	}, Re = (e) => {
		let t = e instanceof Element ? e : e instanceof Node ? e.parentElement : null;
		return t?.closest(".plait-board-container") ? !t.closest(".draw-toolbar, .plait-board-attached, [role=dialog], [data-lakex-shape-catalog]") : !1;
	}, Be = (e, t) => {
		let n = T.current;
		if (!n) return null;
		let r = a.getBoardContainer(n).getBoundingClientRect(), i = x(n) ?? [0, 0], o = n.viewport.zoom || 1;
		return [i[0] + (e - r.left) / o, i[1] + (t - r.top) / o];
	}, Ve = () => te ? Be(te.x, te.y) : null, He = () => {
		let e = T.current, t = Ve();
		e && t && N.insertText(e, t, o === "zh-CN" ? "文本" : "Text");
	}, Ue = () => {
		let e = T.current, t = Ve();
		e && t && N.insertGeometry(e, [t, [t[0] + 160, t[1] + 88]], M.roundRectangle);
	}, We = () => {
		let e = T.current, t = Ve();
		e && t && fr(e, t, [t[0] + 180, t[1]]);
	}, Ge = (e, t) => {
		let n = T.current, r = Be(e, t);
		if (!n || !r) return !1;
		if (!b(n).length) {
			let e = v(n, r);
			e && (p(n), f(n, e));
		}
		return E.current?.captureSelection() ?? b(n).length > 0;
	}, Ke = e.useCallback((e, t) => {
		let n = T.current;
		if (!n || !e.length) return;
		let r = t === "append" ? dr(n, e) : e;
		p(n), s.withNewBatch(n, () => {
			if (t === "replace") for (let e = n.children.length - 1; e >= 0; --e) u.removeNode(n, [e]);
			r.forEach((e) => {
				e.type === "mind" || e.type === "mindmap" ? R.insertMind(n, e) : u.insertNode(n, e, [n.children.length]);
			});
		}), window.requestAnimationFrame(() => {
			window.requestAnimationFrame(() => {
				T.current === n && i.fitViewport(n);
			});
		});
	}, []);
	return /* @__PURE__ */ H("div", {
		ref: C,
		className: `lakex-drawnix-core ${r ? "lakex-drawnix-core--readonly" : ""}`,
		"data-theme": Ee ? "dark" : "light",
		"data-prevent-swipe": !0,
		onPointerDownCapture: (e) => {
			if (e.button === 2 && Re(e.target)) {
				e.preventDefault(), e.stopPropagation(), Ge(e.clientX, e.clientY);
				return;
			}
			if (Le(e.target)) {
				e.preventDefault(), e.stopPropagation(), T.current && (u.setSelection(T.current, null), k(T.current, w.drawing), i.updatePointerType(T.current, M.rectangle)), I((e) => !e);
				return;
			}
			let t = e.target;
			F && !t?.closest("[data-lakex-shape-catalog]") && I(!1);
		},
		onClickCapture: (e) => {
			Le(e.target) && (e.preventDefault(), e.stopPropagation());
		},
		onContextMenuCapture: (e) => {
			Re(e.target) && (e.preventDefault(), e.stopPropagation(), A.current = !0, z(Ge(e.clientX, e.clientY)), I(!1), ne({
				x: e.clientX,
				y: e.clientY
			}));
		},
		onKeyDownCapture: (e) => {
			if (e.key !== "Enter" && e.key !== "Backspace" && e.key !== "Delete" || !e.target?.closest(".slate-editable-container")) return;
			let t = T.current, n = t?.viewport.origination ?? (t ? x(t) : null);
			if (t && n) {
				let e = a.getBoardContainer(t), r = a.getHost(t), i = e.matches(".viewport-container") ? e : e.querySelector(".viewport-container");
				Ce.current = {
					board: t,
					origination: [...n],
					zoom: t.viewport.zoom,
					host: r,
					hostViewBox: r.getAttribute("viewBox"),
					hostWidth: r.style.width,
					hostHeight: r.style.height,
					viewportContainer: i,
					scrollLeft: i?.scrollLeft ?? 0,
					scrollTop: i?.scrollTop ?? 0
				};
			}
		},
		onKeyDown: (e) => {
			let t = e.target?.closest(".slate-editable-container, input, textarea, select"), n = !!t && !!C.current?.contains(t);
			if ((e.key === "Delete" || e.key === "Backspace") && n && e.stopPropagation(), (e.key === "Enter" || e.key === "Backspace" || e.key === "Delete") && n) {
				e.key === "Enter" && (e.stopPropagation(), e.nativeEvent.stopImmediatePropagation());
				let t = Ce.current;
				if (Ce.current = null, t && typeof window < "u") {
					Se.current?.();
					let e = () => {
						if (T.current !== t.board) return;
						let e = t.board.viewport.origination ?? x(t.board);
						(!e || Math.abs(e[0] - t.origination[0]) > .01 || Math.abs(e[1] - t.origination[1]) > .01 || Math.abs(t.board.viewport.zoom - t.zoom) > .001) && i.updateViewport(t.board, t.origination, t.zoom);
						let { host: n } = t;
						t.hostViewBox === null ? n.hasAttribute("viewBox") && n.removeAttribute("viewBox") : n.getAttribute("viewBox") !== t.hostViewBox && n.setAttribute("viewBox", t.hostViewBox), n.style.width !== t.hostWidth && (n.style.width = t.hostWidth), n.style.height !== t.hostHeight && (n.style.height = t.hostHeight), t.viewportContainer && (Math.abs(t.viewportContainer.scrollLeft - t.scrollLeft) > .5 && (t.viewportContainer.scrollLeft = t.scrollLeft), Math.abs(t.viewportContainer.scrollTop - t.scrollTop) > .5 && (t.viewportContainer.scrollTop = t.scrollTop));
					}, n = new MutationObserver(e);
					n.observe(t.host, {
						attributes: !0,
						attributeFilter: ["viewBox", "style"]
					}), window.queueMicrotask(e);
					let r = !0, a = null, o = null, s = () => {
						r && (e(), a = window.requestAnimationFrame(s));
					};
					a = window.requestAnimationFrame(s);
					let c = () => {
						r && (r = !1, n.disconnect(), a !== null && window.cancelAnimationFrame(a), o !== null && window.clearTimeout(o));
					};
					o = window.setTimeout(() => {
						e(), c(), Se.current === c && (Se.current = null);
					}, 360), Se.current = c;
				}
			}
		},
		onKeyUp: (e) => {
			if (e.key !== "Enter" && e.key !== "Backspace" && e.key !== "Delete") return;
			let t = e.target?.closest(".slate-editable-container, input, textarea, select");
			t && C.current?.contains(t) && (e.stopPropagation(), e.nativeEvent.stopImmediatePropagation());
		},
		children: [
			/* @__PURE__ */ V(t, {
				value: Ae,
				viewport: Pe,
				theme: { themeColorMode: W },
				initialLanguage: De,
				initialToolState: { pointer: c.selection },
				tutorial: !1,
				afterInit: (e) => {
					T.current = e, ot(e), ze(e), P(e), e.options.readonly = !!r;
					let t = n?.preset;
					!r && t && t !== "drawing" && !n?.presetInitialized && e.children.length === 0 ? be.current = window.requestAnimationFrame(() => {
						be.current = null, T.current !== e || e.children.length > 0 || (yr(e, t, o), h?.({ presetInitialized: !0 }), xe.current = window.requestAnimationFrame(() => {
							xe.current = null, T.current === e && i.fitViewport(e);
						}));
					}) : _ && n?.plaitViewport == null && e.children.length > 0 && (xe.current = window.requestAnimationFrame(() => {
						xe.current = null, T.current === e && e.children.length > 0 && i.fitViewport(e);
					})), Fe(e), K(e);
				},
				onChange: () => {
					T.current && Fe(T.current);
				},
				onValueChange: (e) => {
					let t = JSON.stringify(e);
					Me.current = t;
					let n = Ne.current;
					if (n.add(t), n.size > 50) {
						let e = n.values().next().value;
						e && n.delete(e);
					}
					je(e), T.current && (Fe(T.current), K(T.current)), h?.({
						version: 2,
						engine: "drawnix",
						plaitValue: e
					});
				},
				onViewportChange: (e) => {
					g?.(e);
				}
			}, De),
			/* @__PURE__ */ V(mt, {
				board: j,
				isZh: o === "zh-CN",
				rootRef: C
			}),
			!r && /* @__PURE__ */ H(B, { children: [
				/* @__PURE__ */ V(Pt, {
					board: j,
					isZh: o === "zh-CN",
					dark: Ee,
					rootRef: C
				}),
				/* @__PURE__ */ V(lt, {
					board: j,
					locale: o,
					open: F,
					onClose: () => I(!1)
				}),
				/* @__PURE__ */ V(Xt, {
					ref: E,
					board: j,
					locale: o,
					dark: Ee,
					toolbarHost: C.current?.querySelector(".draw-toolbar .stack_horizontal") ?? null,
					onOpen: () => I(!1),
					materialStorage: y
				}),
				/* @__PURE__ */ V(Qn, {
					ai: m,
					board: j,
					locale: o,
					dark: Ee,
					toolbarHost: C.current?.querySelector(".draw-toolbar .stack_horizontal") ?? null,
					overlayHost: C.current,
					onOpen: () => I(!1),
					onApply: Ke
				}),
				/* @__PURE__ */ V(dt, {
					board: j,
					locale: o,
					toolbarHost: C.current?.querySelector(".draw-toolbar .stack_horizontal") ?? null
				}),
				/* @__PURE__ */ V(Zt, {
					board: j,
					locale: o,
					dark: Ee,
					hasContextSelection: L,
					position: te,
					onClose: () => {
						ne(null), z(!1);
					},
					onAddText: He,
					onAddShape: Ue,
					onAddLine: We,
					onAddToMaterialLibrary: () => E.current?.addSelectionToLibrary() ?? !1
				}),
				ae && /* @__PURE__ */ V(rr, {
					locale: o,
					anchor: {
						x: ae.x,
						y: ae.y
					},
					recent: ce,
					sourceShape: ae.sourceShape,
					onPick: U,
					onClose: me
				})
			] })
		]
	});
}
export { Sr as default };
