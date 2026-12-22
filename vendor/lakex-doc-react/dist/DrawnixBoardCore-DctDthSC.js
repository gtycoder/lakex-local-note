import e from "react";
import { Drawnix as t, saveAsPng as n, saveAsSvg as r } from "lakex-drawnix";
import { BoardTransforms as i, PlaitBoard as a, PlaitElement as o, PlaitHistoryBoard as s, PlaitPointerType as c, ThemeColorMode as l, Transforms as u, WritableClipboardOperationType as d, addSelectedElement as f, clearSelectedElement as p, deleteTemporaryElements as m, duplicateElements as h, getBoundingRectangleByElements as g, getHitElementByPoint as _, getRectangleByElements as v, getSelectedElements as y, getViewportOrigination as b, toImage as x } from "@plait/core";
import { Alignment as S, BoardCreationMode as C, StrokeStyle as w, buildText as T, getTextEditorsByElement as E, getTextManages as D, setCreationMode as ee } from "@plait/common";
import { ArrowLineMarkerType as O, ArrowLineShape as k, BasicShapes as A, DrawTransforms as j, FlowchartSymbols as M, PlaitDrawElement as te, UMLSymbols as N, createArrowLineElement as P, createDefaultGeometry as F, createGeometryElement as ne, memorizeLatestShape as re, setAutoCompleteCommitHost as ie } from "@plait/draw";
import { MindQueries as ae, MindTransforms as I, PlaitMind as L, canSetAbstract as oe, createEmptyMind as R, getDefaultFontSizeForMindElement as se, getSelectedMindElements as ce, getShapeByElement as le } from "@plait/mind";
import { MarkTypes as ue, PlaitMarkEditor as de, TextTransforms as fe } from "@plait/text-plugins";
import { Fragment as z, jsx as B, jsxs as V } from "react/jsx-runtime";
import { createPortal as H } from "react-dom";
// src/cards/DrawingBoard/mindMapDecorations.ts
var pe = "lakex:mind-marker-click";
function me(e, t) {
	t && (e.children.some((e) => L.isMind(e) && e.shape === "underline") ? t.dataset.rootShape = "underline" : delete t.dataset.rootShape);
}
function he(e, t) {
	let n = a.getElementHost(e), r = !1, i = 0, o = () => {
		r || (r = !0, i = window.requestAnimationFrame(() => {
			r = !1, me(e, t);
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
var ge = [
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
], _e = [{
	key: "bight",
	zh: "弯曲",
	en: "Curved"
}, {
	key: "polyline",
	zh: "折线",
	en: "Polyline"
}], ve = [{
	key: "round-rectangle",
	zh: "圆角矩形",
	en: "Rounded rectangle"
}, {
	key: "underline",
	zh: "下划线",
	en: "Underline"
}], ye = [
	1,
	2,
	3,
	4,
	5,
	6,
	7
], be = {
	1: "#e15b64",
	2: "#e8892d",
	3: "#ddb62f",
	4: "#a3a9b1",
	5: "#949ba4",
	6: "#838b95",
	7: "#707983"
}, xe = {
	1: "#df5d67",
	2: "#e8892d",
	3: "#ddb62f",
	4: "#2fa662",
	5: "#4f8dd8",
	6: "#8866c4",
	7: "#8a929c"
}, Se = [
	"红",
	"橙",
	"黄",
	"绿",
	"蓝",
	"紫",
	"灰"
], Ce = [
	"未开始",
	"25%",
	"50%",
	"75%",
	"进行中",
	"快完成",
	"已完成"
], we = [
	0,
	.2,
	.4,
	.6,
	.8,
	.95,
	1
], Te = [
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
], U = [
	"priority",
	"progress",
	"flag"
];
function Ee(e) {
	return typeof e == "number" && Number.isInteger(e) && e >= 1 && e <= 7;
}
var De = "lakex-mind-marker:";
function Oe(e, t) {
	return `${De}${e}:${t}`;
}
function W(e) {
	if (typeof e != "string" || !e.startsWith("lakex-mind-marker:")) return null;
	let t = e.slice(18).split(":");
	if (t.length !== 2) return null;
	let n = t[0], r = Number(t[1]);
	return !U.includes(n) || !Ee(r) ? null : {
		kind: n,
		value: r
	};
}
function ke(e) {
	let t = e?.data, n = t?.mindMarkers, r = {};
	if (n && typeof n == "object") for (let e of U) {
		let t = n[e];
		Ee(t) && (r[e] = t);
	}
	if (Array.isArray(t?.emojis)) for (let e of t.emojis) {
		let t = W(e?.name);
		t && (r[t.kind] = t.value);
	}
	return r;
}
function Ae(e) {
	let t = ke(e);
	return U.some((e) => t[e] !== void 0);
}
function je(e, t) {
	let n = ke(e), r = U.filter((e) => n[e] !== void 0).length;
	return r ? t ? `${r} 个` : `${r} set` : t ? "无" : "None";
}
function Me(e, t, n) {
	if (e === "priority") return n ? `优先级 ${t}` : `Priority ${t}`;
	if (e === "progress") {
		let e = Ce[Math.max(0, Math.min(Ce.length - 1, t - 1))];
		return n ? `进度 ${e}` : `Progress ${t}`;
	}
	let r = Se[t - 1] ?? String(t);
	return n ? `旗帜 ${r}` : `Flag ${r}`;
}
// src/cards/DrawingBoard/mindMapMarkerEmoji.ts
var Ne = "http://www.w3.org/2000/svg";
function G(e, t = {}) {
	let n = document.createElementNS(Ne, e);
	for (let [e, r] of Object.entries(t)) n.setAttribute(e, String(r));
	return n;
}
function Pe(e) {
	let t = G("g", {
		"data-mind-marker": "priority",
		"data-value": e
	});
	t.append(G("circle", {
		cx: 8,
		cy: 8,
		r: 8,
		fill: be[e] ?? "#8a929c"
	}));
	let n = G("text", {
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
function Fe(e) {
	let t = G("g", {
		"data-mind-marker": "progress",
		"data-value": e
	});
	if (e <= 1) return t.append(G("circle", {
		cx: 8,
		cy: 8,
		r: 8,
		fill: "#989fa8"
	})), t.append(G("path", {
		d: "M8 4.6 V8 L10.6 9.6",
		fill: "none",
		stroke: "#fff",
		"stroke-width": 1.5,
		"stroke-linecap": "round",
		"stroke-linejoin": "round"
	})), t;
	if (e >= 7) return t.append(G("circle", {
		cx: 8,
		cy: 8,
		r: 8,
		fill: "#1fa55e"
	})), t.append(G("path", {
		d: "M4.6 8.3 L7.1 10.7 L11.5 5.8",
		fill: "none",
		stroke: "#fff",
		"stroke-width": 1.8,
		"stroke-linecap": "round",
		"stroke-linejoin": "round"
	})), t;
	let n = we[e - 1] ?? .5;
	return t.append(G("circle", {
		cx: 8,
		cy: 8,
		r: 6.4,
		fill: "none",
		stroke: "#cfd5dc",
		"stroke-width": 2.4
	})), t.append(G("circle", {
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
function Ie(e) {
	let t = G("g", {
		"data-mind-marker": "flag",
		"data-value": e
	});
	return t.append(G("circle", {
		cx: 8,
		cy: 8,
		r: 8,
		fill: xe[e] ?? "#8a929c"
	})), t.append(G("path", {
		d: "M5.1 4.2 V11.8 M5.1 4.4 C6.7 3.2 8.1 5.2 10.7 4.1 V8.2 C8.1 9.3 6.7 7.3 5.1 8.5",
		fill: "none",
		stroke: "#fff",
		"stroke-width": 1.35,
		"stroke-linecap": "round",
		"stroke-linejoin": "round"
	})), t;
}
function Le(e, t) {
	let n = G("svg", {
		viewBox: "0 0 16 16",
		width: 16,
		height: 16,
		"aria-hidden": "true",
		focusable: "false"
	});
	return n.append(e === "priority" ? Pe(t) : e === "progress" ? Fe(t) : Ie(t)), n;
}
function Re(e) {
	let t = e;
	if (t.__lakexMindMarkerEmojiInstalled) return;
	let n = t.renderEmoji;
	t.__lakexMindMarkerEmojiInstalled = !0, t.renderEmoji = (t, r) => {
		let i = W(r?.emojiItem?.name);
		if (!i) {
			if (n) return n.call(e, t, r);
			throw Error("No implementation for renderEmoji method.");
		}
		let a = document.createElement("span");
		a.className = "lakex-mind-marker-emoji", a.dataset.mindMarker = i.kind, a.dataset.value = String(i.value), a.setAttribute("aria-label", Me(i.kind, i.value, !0)), a.style.display = "inline-flex", a.style.width = `${r.fontSize}px`, a.style.height = `${r.fontSize}px`, a.style.flex = `0 0 ${r.fontSize}px`, a.append(Le(i.kind, i.value));
		let o = (e) => e.stopPropagation(), s = (t) => {
			t.preventDefault(), t.stopPropagation();
			let n = a.getBoundingClientRect();
			window.dispatchEvent(new CustomEvent(pe, { detail: {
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
function ze(e) {
	let t = y(e);
	if (!t.length) return null;
	let n = ce(e, t);
	return n.length === t.length ? n : null;
}
function K(e, t) {
	let n = y(e);
	n.length === t.length && t.every((e) => n.includes(e)) || (p(e), f(e, t));
}
function Be(e, t) {
	if (!t.length) return null;
	let n = t.map((t) => {
		try {
			return ae.getCorrectLayoutByElement(e, t);
		} catch {
			return t.layout ?? "standard";
		}
	});
	return n.every((e) => e === n[0]) ? n[0] : null;
}
function Ve(e, t) {
	if (t.some((e) => L.isMind(e))) return ge;
	let n = null;
	try {
		for (let r of t) {
			let t = ae.getAvailableSubLayoutsByElement(e, r);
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
	if (!n || !n.size) return ge;
	let r = ge.filter((e) => n.has(e.key));
	return r.length ? r : ge;
}
function He(e, t, n) {
	K(e, t), I.setLayout(e, n);
}
function Ue(e, t) {
	if (!t.length) return null;
	let n = t.map((t) => le(e, t));
	return n.every((e) => e === n[0]) ? n[0] : null;
}
function We(e, t, n) {
	K(e, t), I.setShape(e, n);
}
function Ge(e, t) {
	if (!t.length) return null;
	let n = t.map((e) => e.branchShape ?? "bight");
	return n.every((e) => e === n[0]) ? n[0] : null;
}
function Ke(e, t, n) {
	t.length && (K(e, t), I.setBranchShape(e, n));
}
function qe(e, t) {
	if (!e.length) return null;
	let n = e.map((e) => ke(e)[t]);
	return n[0] === void 0 ? null : n.every((e) => e === n[0]) ? n[0] : null;
}
function Je(e, t) {
	let n = Array.isArray(t) ? t.filter((e) => !W(e?.name)) : [], r = [];
	return [
		"priority",
		"progress",
		"flag"
	].forEach((t) => {
		let n = e[t];
		n !== void 0 && r.push({ name: Oe(t, n) });
	}), [...n, ...r];
}
function Ye(e, t, n, r) {
	let i = t.length > 0 && t.every((e) => ke(e)[n] === r);
	K(e, t);
	let o = t.map((t) => a.findPath(e, t));
	s.withNewBatch(e, () => {
		t.forEach((t, a) => {
			let s = { ...ke(t) };
			i ? delete s[n] : s[n] = r;
			let c = { ...t.data };
			Object.keys(s).length ? c.mindMarkers = s : delete c.mindMarkers;
			let l = Je(s, c.emojis);
			l.length ? c.emojis = l : delete c.emojis, u.setNode(e, { data: c }, o[a]);
		});
	});
}
function Xe(e, t) {
	K(e, t);
	let n = t.map((t) => a.findPath(e, t));
	s.withNewBatch(e, () => {
		n.forEach((n, r) => {
			let i = { ...t[r].data };
			delete i.mindMarkers;
			let a = Je({}, i.emojis);
			a.length ? i.emojis = a : delete i.emojis, u.setNode(e, { data: i }, n);
		});
	});
}
function Ze(e) {
	let t = [], n = (r) => {
		for (let i of r) {
			let r = i;
			if (r && typeof r == "object") {
				if (L.isMind(r)) {
					let n = ke(r), i = r.data, o = (Array.isArray(i.emojis) ? i.emojis : []).some((e) => !!W(e?.name));
					Object.keys(n).length && !o && t.push({
						path: a.findPath(e, r),
						data: {
							...i,
							emojis: Je(n, i.emojis)
						}
					});
				}
				Array.isArray(r.children) && n(r.children);
			}
		}
	};
	return n(e.children), t.length ? (s.withNewBatch(e, () => {
		t.forEach(({ path: t, data: n }) => u.setNode(e, { data: n }, t));
	}), !0) : !1;
}
function Qe(e) {
	return e.length > 0 && e.every((e) => oe(e));
}
function $e(e, t) {
	I.insertAbstract(e, t);
}
function et(e) {
	try {
		return de.getMarksByElement(e.data?.topic) ?? {};
	} catch {
		return {};
	}
}
function tt(e) {
	if (!e.length) return null;
	let t = e.map((e) => {
		let t = Number(et(e)[ue.fontSize]);
		if (Number.isFinite(t) && t > 0) return t;
		try {
			return se(e) ?? 14;
		} catch {
			return 14;
		}
	});
	return t.every((e) => e === t[0]) ? t[0] : null;
}
function nt(e) {
	if (!e.length) return null;
	let t = e.map((e) => String(et(e)[ue.color] ?? ""));
	return t.every((e) => e === t[0]) && t[0] || null;
}
function rt(e, t) {
	if (!e.length) return !1;
	let n = ue[t];
	return e.every((e) => !!et(e)[n]);
}
function it(e) {
	let t = [];
	for (let n of e) try {
		t.push(...E(n) ?? []);
	} catch {}
	return t;
}
function at(e, t, n) {
	K(e, t);
	let r = it(t), i = 14;
	try {
		i = se(t[0]) ?? 14;
	} catch {}
	fe.setFontSize(e, String(n), i, r.length ? r : void 0);
}
function ot(e, t, n) {
	K(e, t);
	let r = it(t);
	fe.setTextMarks(e, ue[n], r.length ? r : void 0);
}
function st(e) {
	if (!e.length) return "left";
	let t = e.map((e) => {
		let t = e.data?.topic;
		return t?.align === "center" || t?.align === "right" ? t.align : "left";
	});
	return t.every((e) => e === t[0]) ? t[0] : "left";
}
function ct(e, t, n) {
	K(e, t);
	let r = it(t);
	fe.setTextAlign(e, n, r.length ? r : void 0);
}
// src/cards/DrawingBoard/LakexShapeCatalog.tsx
var q = (e, t, n) => ({
	pointer: e,
	zh: t,
	en: n
}), lt = [
	{
		key: "basic",
		zh: "基础图形",
		en: "Basic",
		shapes: [
			q(A.rectangle, "矩形", "Rectangle"),
			q(A.roundRectangle, "圆角矩形", "Rounded rectangle"),
			q(A.ellipse, "圆形", "Ellipse"),
			q(A.triangle, "三角形", "Triangle"),
			q(A.diamond, "菱形", "Diamond"),
			q(A.parallelogram, "平行四边形", "Parallelogram"),
			q(A.trapezoid, "梯形", "Trapezoid"),
			q(A.cross, "十字", "Cross"),
			q(A.pentagon, "五边形", "Pentagon"),
			q(A.hexagon, "六边形", "Hexagon"),
			q(A.octagon, "八边形", "Octagon"),
			q(A.star, "星形", "Star"),
			q(A.leftArrow, "左箭头", "Left arrow"),
			q(A.rightArrow, "右箭头", "Right arrow"),
			q(A.twoWayArrow, "双向箭头", "Two-way arrow"),
			q(A.comment, "标注", "Callout"),
			q(A.roundComment, "圆角标注", "Rounded callout"),
			q(A.cloud, "云形", "Cloud")
		]
	},
	{
		key: "flowchart",
		zh: "流程图",
		en: "Flowchart",
		shapes: [
			q(M.process, "流程", "Process"),
			q(M.terminal, "开始/结束", "Start / End"),
			q(M.decision, "判断", "Decision"),
			q(M.data, "数据", "Data"),
			q(M.connector, "连接符", "Connector"),
			q(M.manualInput, "手动输入", "Manual input"),
			q(M.preparation, "准备", "Preparation"),
			q(M.predefinedProcess, "子流程", "Subprocess"),
			q(M.document, "文档", "Document"),
			q(M.multiDocument, "多文档", "Multiple documents"),
			q(M.database, "数据库", "Database"),
			q(M.internalStorage, "内部存储", "Internal storage"),
			q(M.delay, "延迟", "Delay"),
			q(M.display, "显示", "Display"),
			q(M.offPage, "页外连接", "Off-page connector"),
			q(M.noteSquare, "注释", "Note")
		]
	},
	{
		key: "smart",
		zh: "Smart",
		en: "Smart",
		shapes: [
			q(N.actor, "角色", "Actor"),
			q(N.useCase, "用例", "Use case"),
			q(N.component, "组件", "Component"),
			q(N.container, "容器", "Container"),
			q(N.note, "便签", "Note"),
			q(N.package, "包", "Package")
		]
	},
	{
		key: "uml",
		zh: "UML",
		en: "UML",
		shapes: [
			q(N.simpleClass, "简单类", "Simple class"),
			q(N.class, "类", "Class"),
			q(N.interface, "接口", "Interface"),
			q(N.object, "对象", "Object"),
			q(N.componentBox, "组件框", "Component box"),
			q(N.activityClass, "活动", "Activity"),
			q(N.branchMerge, "分支/合并", "Branch / Merge"),
			q(N.port, "端口", "Port"),
			q(N.combinedFragment, "组合片段", "Combined fragment"),
			q(N.template, "模板", "Template"),
			q(N.activation, "激活", "Activation"),
			q(N.deletion, "销毁", "Deletion")
		]
	},
	{
		key: "er",
		zh: "ER",
		en: "ER",
		shapes: [
			q(A.rectangle, "实体", "Entity"),
			q(A.roundRectangle, "弱实体", "Weak entity"),
			q(A.diamond, "关系", "Relationship"),
			q(A.ellipse, "属性", "Attribute"),
			q(A.parallelogram, "关联实体", "Associative entity"),
			q(N.class, "实体明细", "Entity details")
		]
	}
];
function ut({ pointer: e }) {
	switch (String(e)) {
		case A.rectangle: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16"
			})
		});
		case A.roundRectangle: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16",
				rx: "3"
			})
		});
		case A.ellipse: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("ellipse", {
				cx: "16",
				cy: "16",
				rx: "9",
				ry: "9"
			})
		});
		case A.triangle: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M16 8L25 24L7 24Z" })
		});
		case A.diamond: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M16 7L25 16L16 25L7 16Z" })
		});
		case A.parallelogram: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M11 9L27 9L21 23L5 23Z" })
		});
		case A.trapezoid: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M9 10L23 10L26 22L6 22Z" })
		});
		case A.cross: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M18.8 7C19.5 7 20.1 7.5 20.1 8.2V11.9H23.8C24.5 11.9 25 12.4 25 13.1V18.9C25 19.6 24.5 20.1 23.8 20.1H20.1V23.8C20.1 24.5 19.5 25 18.8 25H13.1C12.4 25 11.9 24.5 11.9 23.8V20.1H8.2C7.5 20.1 7 19.6 7 18.9V13.1C7 12.4 7.5 11.9 8.2 11.9H11.9V8.2C11.9 7.5 12.4 7 13.1 7Z" })
		});
		case A.pentagon: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M16 7L25.1 13.6L21.6 24.4H10.4L6.9 13.6Z" })
		});
		case A.hexagon: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M11 8H21L26 16L21 24H11L6 16Z" })
		});
		case A.octagon: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M11 7H21L25 11V21L21 25H11L7 21V11Z" })
		});
		case A.star: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M16 6L18.5 12.5L25.5 13L20 17.5L21.8 24.5L16 20.5L10.2 24.5L12 17.5L6.5 13L13.5 12.5Z" })
		});
		case A.leftArrow: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M7 16L16 7V12H25V20H16V25Z" })
		});
		case A.rightArrow: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M25 16L16 25V20H7V12H16V7Z" })
		});
		case A.twoWayArrow: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M7 16L13 10V14H19V10L25 16L19 22V18H13V22Z" })
		});
		case A.comment: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M6 8H26V19H14L9 24V19H6Z" })
		});
		case A.roundComment: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M6 12C6 9.8 7.8 8 10 8H22C24.2 8 26 9.8 26 12V17C26 19.2 24.2 21 22 21H14L9 25V21H10C7.8 21 6 19.2 6 17Z" })
		});
		case A.cloud: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M9 22C6.8 22 5 20.2 5 18C5 16.1 6.3 14.5 8.1 14.1C8 13.8 8 13.4 8 13C8 10.2 10.2 8 13 8C14.5 8 15.8 8.7 16.7 9.7C17.6 8.6 19 8 20.5 8C23.5 8 26 10.5 26 13.5C26 13.7 26 13.8 26 14C27.7 14.5 29 16.1 29 18C29 20.2 27.2 22 25 22Z" })
		});
		case M.process: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16"
			})
		});
		case M.terminal: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "6",
				y: "9",
				width: "20",
				height: "14",
				rx: "7"
			})
		});
		case M.decision: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M16 7L25 16L16 25L7 16Z" })
		});
		case M.data: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M11 9L27 9L21 23L5 23Z" })
		});
		case M.connector: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("circle", {
				cx: "16",
				cy: "16",
				r: "8"
			})
		});
		case M.manualInput: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M6 12L26 8L26 24H6Z" })
		});
		case M.preparation: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M10 8H22L27 16L22 24H10L5 16Z" })
		});
		case M.predefinedProcess: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("rect", {
				x: "7",
				y: "8",
				width: "18",
				height: "16"
			}), /* @__PURE__ */ B("path", { d: "M10 8V24M22 8V24" })]
		});
		case M.document: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M7 8H25V20C25 20 22 24 16 20C10 16 7 24 7 24Z" })
		});
		case M.multiDocument: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("path", { d: "M9 10H25V20C25 20 22 24 17 20V22C17 22 14 26 9 22Z" }), /* @__PURE__ */ B("path", { d: "M7 6H23V10H9V18C7 18 7 16.5 7 16.5Z" })]
		});
		case M.database: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("ellipse", {
				cx: "16",
				cy: "9",
				rx: "9",
				ry: "3.5"
			}), /* @__PURE__ */ B("path", { d: "M7 9V23C7 25 11 26.5 16 26.5S25 25 25 23V9M7 16C7 18 11 19.5 16 19.5S25 18 25 16" })]
		});
		case M.internalStorage: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("rect", {
				x: "7",
				y: "8",
				width: "18",
				height: "16"
			}), /* @__PURE__ */ B("path", { d: "M7 10H25M9 8V24" })]
		});
		case M.delay: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M6 8H21A5 8 0 0 1 21 24H6Z" })
		});
		case M.display: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M8 8H26A3 8 0 0 1 26 24H8L4 16Z" })
		});
		case M.offPage: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M7 8H25V18L16 25L7 18Z" })
		});
		case M.noteSquare: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M12 8H8V24H12" })
		});
		case N.actor: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("circle", {
				cx: "16",
				cy: "6",
				r: "3"
			}), /* @__PURE__ */ B("path", { d: "M16 9V18M9 13H23M16 18L10 27M16 18L22 27" })]
		});
		case N.useCase: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("ellipse", {
				cx: "16",
				cy: "16",
				rx: "11",
				ry: "8"
			})
		});
		case N.component: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [
				/* @__PURE__ */ B("rect", {
					x: "6",
					y: "8",
					width: "20",
					height: "16"
				}),
				/* @__PURE__ */ B("rect", {
					x: "4",
					y: "12",
					width: "5",
					height: "3",
					rx: "1"
				}),
				/* @__PURE__ */ B("rect", {
					x: "4",
					y: "18",
					width: "5",
					height: "3",
					rx: "1"
				})
			]
		});
		case N.container: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("rect", {
				x: "4",
				y: "8",
				width: "24",
				height: "16"
			}), /* @__PURE__ */ B("path", { d: "M11 8V24" })]
		});
		case N.note: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("path", { d: "M6 6H20L26 12V26H6ZM20 6V12H26" }), /* @__PURE__ */ B("path", { d: "M10 16H22M10 21H18" })]
		});
		case N.package: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M4 10H14L17 13H28V26H4ZM4 10V6H14L17 10" })
		});
		case N.simpleClass: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20"
			})
		});
		case N.class: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("rect", {
				x: "6",
				y: "5",
				width: "20",
				height: "22"
			}), /* @__PURE__ */ B("path", { d: "M6 11H26M6 18H26" })]
		});
		case N.interface: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20"
			}), /* @__PURE__ */ B("path", { d: "M6 13H26" })]
		});
		case N.object: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20"
			})
		});
		case N.componentBox: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [
				/* @__PURE__ */ B("rect", {
					x: "4",
					y: "8",
					width: "24",
					height: "16"
				}),
				/* @__PURE__ */ B("rect", {
					x: "21",
					y: "9",
					width: "6",
					height: "7"
				}),
				/* @__PURE__ */ B("rect", {
					x: "19",
					y: "10",
					width: "2",
					height: "1.5"
				}),
				/* @__PURE__ */ B("rect", {
					x: "19",
					y: "13",
					width: "2",
					height: "1.5"
				})
			]
		});
		case N.activityClass: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20"
			}), /* @__PURE__ */ B("path", { d: "M8.5 6V26M23.5 6V26" })]
		});
		case N.branchMerge: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M16 7L25 16L16 25L7 16Z" })
		});
		case N.port: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16"
			})
		});
		case N.combinedFragment: return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: [
				/* @__PURE__ */ B("rect", {
					x: "6",
					y: "6",
					width: "20",
					height: "20"
				}),
				/* @__PURE__ */ B("path", { d: "M6 6L6 12L12 6Z" }),
				/* @__PURE__ */ B("path", { d: "M7 11V7H11" })
			]
		});
		case N.template: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "6",
				y: "6",
				width: "20",
				height: "20",
				rx: "3",
				strokeDasharray: "3 2"
			})
		});
		case N.activation: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "12",
				y: "6",
				width: "8",
				height: "20"
			})
		});
		case N.deletion: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("path", { d: "M9 9L23 23M23 9L9 23" })
		});
		default: return /* @__PURE__ */ B("svg", {
			viewBox: "0 0 32 32",
			"aria-hidden": "true",
			children: /* @__PURE__ */ B("rect", {
				x: "8",
				y: "8",
				width: "16",
				height: "16"
			})
		});
	}
}
function dt({ board: t, locale: n, open: r, onClose: a }) {
	let [o, s] = e.useState("basic"), c = e.useRef(null), l = e.useRef({}), u = e.useRef(null), d = n === "zh-CN";
	return r ? /* @__PURE__ */ V("section", {
		className: "lakex-shape-catalog",
		"data-lakex-shape-catalog": !0,
		"aria-label": d ? "图形库" : "Shape library",
		children: [/* @__PURE__ */ B("div", {
			className: "lakex-shape-catalog__tabs",
			role: "tablist",
			children: lt.map((e) => /* @__PURE__ */ B("button", {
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
		}), /* @__PURE__ */ B("div", {
			ref: c,
			className: "lakex-shape-catalog__body",
			onScroll: (e) => {
				if (u.current) return;
				let t = e.currentTarget;
				if (t.scrollTop + t.clientHeight >= t.scrollHeight - 2) {
					s(lt[lt.length - 1].key);
					return;
				}
				let n = t.scrollTop + Math.min(t.clientHeight * .28, 128), r = lt[0].key;
				for (let e of lt) {
					let t = l.current[e.key];
					t && t.offsetTop <= n && (r = e.key);
				}
				s(r);
			},
			children: lt.map((e) => /* @__PURE__ */ V("section", {
				ref: (t) => {
					l.current[e.key] = t;
				},
				className: "lakex-shape-catalog__section",
				"data-shape-category": e.key,
				"aria-labelledby": `lakex-shape-category-${e.key}`,
				children: [/* @__PURE__ */ B("div", {
					id: `lakex-shape-category-${e.key}`,
					className: "lakex-shape-catalog__title",
					children: d ? e.zh : e.en
				}), /* @__PURE__ */ B("div", {
					className: "lakex-shape-catalog__grid",
					children: e.shapes.map((e, n) => {
						let r = d ? e.zh : e.en;
						return /* @__PURE__ */ B("button", {
							type: "button",
							className: "lakex-shape-catalog__shape",
							title: r,
							"aria-label": r,
							onClick: () => {
								t && (ee(t, C.drawing), i.updatePointerType(t, e.pointer), a());
							},
							children: /* @__PURE__ */ B(ut, { pointer: e.pointer })
						}, `${e.pointer}-${n}`);
					})
				})]
			}, e.key))
		})]
	}) : null;
}
// src/cards/DrawingBoard/LakexExportMenu.tsx
var ft = () => /* @__PURE__ */ B("svg", {
	viewBox: "0 0 24 24",
	"aria-hidden": "true",
	children: /* @__PURE__ */ B("path", { d: "M12 3v11m0 0 4-4m-4 4-4-4M5 16v4h14v-4" })
});
function pt({ board: t, locale: i, toolbarHost: a }) {
	let [o, s] = e.useState(!1), c = i === "zh-CN" ? {
		export: "导出",
		svg: "导出 SVG",
		png: "导出 PNG"
	} : {
		export: "Export",
		svg: "Export SVG",
		png: "Export PNG"
	}, l = (e) => {
		t && (s(!1), e(t));
	};
	return a ? H(/* @__PURE__ */ V("div", {
		className: "lakex-drawnix-export",
		"data-lakex-export-menu": !0,
		children: [/* @__PURE__ */ B("button", {
			type: "button",
			className: "lakex-drawnix-export__trigger",
			title: c.export,
			"aria-label": c.export,
			"aria-expanded": o,
			onPointerDown: (e) => e.stopPropagation(),
			onClick: () => s((e) => !e),
			children: /* @__PURE__ */ B(ft, {})
		}), o && /* @__PURE__ */ V("div", {
			className: "lakex-drawnix-export__menu",
			role: "menu",
			children: [/* @__PURE__ */ B("button", {
				type: "button",
				role: "menuitem",
				onClick: () => l(r),
				children: c.svg
			}), /* @__PURE__ */ B("button", {
				type: "button",
				role: "menuitem",
				onClick: () => l(n),
				children: c.png
			})]
		})]
	}), a) : null;
}
// src/cards/DrawingBoard/LakexBoardZoomActions.tsx
function mt(e, t) {
	if (!e) return null;
	for (let n of e.querySelectorAll("input[type=\"radio\"]")) {
		let e = n.getAttribute("aria-label") ?? "";
		if (t.some((t) => e.startsWith(t))) return n;
	}
	return null;
}
function ht(e) {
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
function gt({ board: t, isZh: n, rootRef: r }) {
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
		let e = () => c(!!mt(r.current, ["手形工具", "Hand"])?.checked);
		e();
		let n = window.setInterval(e, 200);
		return () => window.clearInterval(n);
	}, [
		t,
		a,
		r
	]);
	let l = () => {
		let e = mt(r.current, ["手形工具", "Hand"]);
		if (e) {
			if (e.checked) {
				let e = mt(r.current, ["选择", "Selection"]);
				e && ht(e);
			} else ht(e);
			window.setTimeout(() => c(!!mt(r.current, ["手形工具", "Hand"])?.checked), 60);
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
	return H(/* @__PURE__ */ V(z, { children: [
		/* @__PURE__ */ B("button", {
			type: "button",
			className: "tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action",
			"data-lakex-zoom-action": "actual",
			title: u.actualTitle,
			"aria-label": u.actualTitle,
			onClick: () => i.updateZoom(t, 1),
			children: /* @__PURE__ */ B("div", {
				className: "tool-icon__icon",
				"aria-hidden": "true",
				children: /* @__PURE__ */ B("svg", {
					viewBox: "0 0 16 16",
					xmlns: "http://www.w3.org/2000/svg",
					children: /* @__PURE__ */ B("text", {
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
		/* @__PURE__ */ B("button", {
			type: "button",
			className: "tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action",
			"data-lakex-zoom-action": "fit",
			title: u.fitTitle,
			"aria-label": u.fitTitle,
			onClick: () => i.fitViewport(t),
			children: /* @__PURE__ */ B("div", {
				className: "tool-icon__icon",
				"aria-hidden": "true",
				children: /* @__PURE__ */ V("svg", {
					viewBox: "0 0 16 16",
					xmlns: "http://www.w3.org/2000/svg",
					fill: "none",
					stroke: "currentColor",
					strokeWidth: "1.4",
					strokeLinecap: "round",
					strokeLinejoin: "round",
					children: [/* @__PURE__ */ B("path", { d: "M2.5 5.5V2.5H5.5M10.5 2.5H13.5V5.5M13.5 10.5V13.5H10.5M5.5 13.5H2.5V10.5" }), /* @__PURE__ */ B("rect", {
						x: "5.3",
						y: "5.3",
						width: "5.4",
						height: "5.4",
						rx: "1",
						strokeWidth: "1.1"
					})]
				})
			})
		}),
		/* @__PURE__ */ B("button", {
			type: "button",
			className: "tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action",
			"data-lakex-zoom-action": "hand",
			"data-active": s ? "true" : void 0,
			"aria-pressed": s,
			title: u.hand,
			"aria-label": u.hand,
			onClick: l,
			children: /* @__PURE__ */ B("div", {
				className: "tool-icon__icon",
				"aria-hidden": "true",
				children: /* @__PURE__ */ B("svg", {
					viewBox: "0 0 16 16",
					xmlns: "http://www.w3.org/2000/svg",
					children: /* @__PURE__ */ B("g", {
						stroke: "none",
						fill: "currentColor",
						children: /* @__PURE__ */ B("path", { d: "M8.44583468,0.500225887 C9.07406934,0.510185679 9.54739531,0.839591366 9.86192311,1.34305279 C9.89696656,1.39914649 9.92878401,1.45492964 9.9576026,1.50991157 L9.9576026,1.50991157 L10.0210033,1.64201027 L10.061978,1.62350755 C10.1972891,1.56834247 10.3444107,1.53218464 10.5027907,1.51755353 L10.5027907,1.51755353 L10.6649031,1.51019133 C11.4883708,1.51019133 12.0208782,1.99343346 12.3023042,2.66393278 C12.3903714,2.87392911 12.4344191,3.10047818 12.4339446,3.3257952 L12.4339446,3.3257952 L12.4360033,3.80501027 L12.5160535,3.78341501 C12.6124478,3.76124046 12.7138812,3.74739854 12.820201,3.74250274 L12.820201,3.74250274 L12.9833264,3.74194533 C13.6121166,3.7657478 14.0645887,4.0801724 14.3087062,4.56112689 C14.4521117,4.8436609 14.4987984,5.11349437 14.4999262,5.33449618 L14.4999262,5.33449618 L14.3922653,12.049414 C14.3784752,12.909177 14.0717787,13.7360948 13.5212406,14.3825228 C13.4055676,14.5183496 13.2843697,14.643961 13.1582361,14.7596335 C12.4634771,15.3967716 11.755103,15.6538706 11.1897396,15.7000055 L11.1897396,15.7000055 L7.4723083,15.6798158 C7.14276373,15.634268 6.81580098,15.5154267 6.49455235,15.3472501 C6.25643701,15.2225944 6.06881706,15.0975452 5.88705731,14.9494308 L5.88705731,14.9494308 L2.55198782,11.500873 C2.39559475,11.3769079 2.17626793,11.1748532 1.9548636,10.9139403 C1.57867502,10.4706225 1.33501976,10.0139923 1.30330257,9.52833025 C1.28093191,9.18578476 1.37200912,8.85641102 1.5826788,8.56872564 C1.82538833,8.23725279 2.12881965,8.02107162 2.47470569,7.92957033 C2.95807982,7.80169771 3.42705723,7.92468989 3.86509644,8.18731167 C4.04431391,8.29475961 4.1816109,8.40304483 4.26225571,8.47866867 L4.26225571,8.47866867 L4.61400328,8.79701027 L4.57247249,3.59275349 L4.57628524,3.46204923 C4.5897691,3.23444442 4.64087578,2.95701848 4.75937106,2.66961597 C5.01017272,2.06131302 5.49670227,1.64692543 6.21363856,1.60818786 C6.44223508,1.59583681 6.65042099,1.62176802 6.83696985,1.68057551 L6.83696985,1.68057551 L6.86400328,1.69001027 C6.88501862,1.63593052 6.90764242,1.58175442 6.9331867,1.52672633 L6.9331867,1.52672633 L7.01883595,1.35955614 C7.31549194,0.832047939 7.79476072,0.48993549 8.44583468,0.500225887 Z M8.42684173,1.70001476 C8.26825412,1.69756905 8.16339456,1.77242008 8.06478367,1.94776814 C8.03967773,1.99241107 8.01831703,2.03811495 8.00083464,2.07855067 L8.00083464,2.07855067 L7.94879157,2.2035905 L7.94354455,2.20731401 L7.943,3.161 L7.97170661,3.16123746 L7.97170661,7.60991883 L6.77170661,7.60991883 L6.771,3.338 L6.74362358,3.33880359 C6.74284189,3.29064626 6.73014163,3.20282206 6.7002616,3.11094408 L6.66446012,3.01903385 C6.58982025,2.85766739 6.49843292,2.79455071 6.27838133,2.80644008 C6.07001018,2.81769881 5.95642108,2.91444507 5.86877664,3.12702089 C5.79792279,3.29887224 5.77228127,3.48655908 5.77246879,3.58977183 L5.77246879,3.58977183 L5.83613619,11.5252021 L3.41863956,9.33477657 L3.31637296,9.25979571 L3.24805011,9.21651224 C3.06096922,9.10434987 2.89279975,9.06024641 2.78159879,9.0896637 C2.71007735,9.10858411 2.63607367,9.1613084 2.55086305,9.27768211 C2.51020424,9.33320478 2.49638061,9.38319687 2.50075171,9.4501283 C2.51206889,9.62341997 2.64503022,9.87260054 2.86983366,10.1375191 C3.03268834,10.3294345 3.19762053,10.4813781 3.35554956,10.6131022 L3.35554956,10.6131022 L6.68454317,14.0569073 C6.71106575,14.0773808 6.74806086,14.1037158 6.79369091,14.1335929 L6.79369091,14.1335929 L6.95464838,14.2315311 L7.05111031,14.2841211 C7.25978123,14.3933622 7.46253523,14.4670573 7.55685495,14.4854708 L7.55685495,14.4854708 L11.1407985,14.5022108 C11.1503576,14.5013899 11.1627905,14.4997539 11.1779002,14.4971772 L11.1779002,14.4971772 L11.2991076,14.4694224 C11.3491682,14.4557375 11.4083624,14.437284 11.4751158,14.4130563 C11.769383,14.3062543 12.066676,14.1324596 12.3471758,13.8752234 C12.4371203,13.7927386 12.5240597,13.7026333 12.607654,13.6044743 C12.9760464,13.1719172 13.183059,12.6137678 13.1924195,12.030173 L13.1924195,12.030173 L13.3000132,5.32832551 C13.2997939,5.29016685 13.2826117,5.19085946 13.2386527,5.10425262 C13.1843838,4.99733326 13.1129774,4.94771265 12.9379578,4.94108739 C12.6814739,4.93138871 12.534132,5.11189595 12.4756792,5.39480062 L12.4768718,7.52734922 L11.2768718,7.52734922 L11.276,5.688 L11.2462883,5.6883208 L11.2339541,3.32771285 C11.2341,3.2560396 11.2209054,3.18817621 11.1957482,3.12818892 C11.0820579,2.85732094 10.9199288,2.71019133 10.6649031,2.71019133 C10.456829,2.71019133 10.3197487,2.87378067 10.2524297,3.11264939 L10.2530225,7.512783 L9.05302254,7.512783 L9.053,3.288 L9.01554331,3.28724203 L8.98800328,2.29901027 L8.9629175,2.22263368 C8.94515567,2.17417174 8.92167756,2.11937748 8.8924232,2.06330056 L8.8924232,2.06330056 L8.84420197,1.9788544 C8.72758855,1.79219249 8.59915015,1.70280728 8.42684173,1.70001476 Z" })
					})
				})
			})
		})
	] }), a);
}
// src/cards/DrawingBoard/LakexMindMapMenu.tsx
function _t({ kind: e }) {
	let t = {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.5,
		strokeLinecap: "round",
		strokeLinejoin: "round"
	}, n = /* @__PURE__ */ V(z, { children: [
		/* @__PURE__ */ B("rect", {
			x: 1.5,
			y: 8,
			width: 7,
			height: 8,
			rx: 2,
			...t
		}),
		/* @__PURE__ */ B("path", {
			d: "M8.5 12H12",
			...t
		}),
		/* @__PURE__ */ B("path", {
			d: "M12 12C15 12 15 4 18 4H22",
			...t
		}),
		/* @__PURE__ */ B("path", {
			d: "M12 12H22",
			...t
		}),
		/* @__PURE__ */ B("path", {
			d: "M12 12C15 12 15 20 18 20H22",
			...t
		})
	] });
	if (e === "standard") return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ B("rect", {
			x: 8,
			y: 8,
			width: 8,
			height: 8,
			rx: 2,
			...t
		}), /* @__PURE__ */ B("path", {
			d: "M8 12H2M16 12H22M12 8V2M12 16V22",
			...t
		})]
	});
	if (e === "left") return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: /* @__PURE__ */ B("g", {
			transform: "translate(24 0) scale(-1 1)",
			children: n
		})
	});
	if (e === "right") return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: n
	});
	if (e === "upward" || e === "downward") return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: /* @__PURE__ */ B("g", {
			transform: e === "upward" ? "rotate(-90 12 12)" : "rotate(90 12 12)",
			children: n
		})
	});
	let r = e === "right-top-indented" || e === "left-top-indented", i = e === "left-top-indented" || e === "left-bottom-indented", a = r ? /* @__PURE__ */ V(z, { children: [/* @__PURE__ */ B("rect", {
		x: 1.5,
		y: 1.5,
		width: 8,
		height: 5,
		rx: 1.5,
		...t
	}), /* @__PURE__ */ B("path", {
		d: "M5.5 6.5V21M5.5 11H16M5.5 15H21M5.5 19H13",
		...t
	})] }) : /* @__PURE__ */ V(z, { children: [/* @__PURE__ */ B("rect", {
		x: 1.5,
		y: 17.5,
		width: 8,
		height: 5,
		rx: 1.5,
		...t
	}), /* @__PURE__ */ B("path", {
		d: "M5.5 17.5V3M5.5 13H16M5.5 9H21M5.5 5H13",
		...t
	})] });
	return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: i ? /* @__PURE__ */ B("g", {
			transform: "translate(24 0) scale(-1 1)",
			children: a
		}) : a
	});
}
function vt({ kind: e }) {
	return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.8,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: e === "bight" ? /* @__PURE__ */ V(z, { children: [
			/* @__PURE__ */ B("path", { d: "M4 12C9 12 9.2 5 20 5" }),
			/* @__PURE__ */ B("path", { d: "M4 12H20" }),
			/* @__PURE__ */ B("path", { d: "M4 12C9 12 9.2 19 20 19" })
		] }) : /* @__PURE__ */ V(z, { children: [
			/* @__PURE__ */ B("path", { d: "M10 5V19" }),
			/* @__PURE__ */ B("path", { d: "M10 5H20" }),
			/* @__PURE__ */ B("path", { d: "M4 12H20" }),
			/* @__PURE__ */ B("path", { d: "M10 19H20" })
		] })
	});
}
function yt({ kind: e }) {
	return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.5,
		strokeLinecap: "round",
		children: e === "round-rectangle" ? /* @__PURE__ */ B("rect", {
			x: 3,
			y: 7,
			width: 18,
			height: 10,
			rx: 5
		}) : /* @__PURE__ */ V(z, { children: [/* @__PURE__ */ B("text", {
			x: 12,
			y: 13,
			textAnchor: "middle",
			fontSize: 11,
			fill: "currentColor",
			stroke: "none",
			children: "A"
		}), /* @__PURE__ */ B("path", { d: "M4 18H20" })] })
	});
}
function bt({ kind: e, value: t }) {
	if (e === "priority") return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 16 16",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ B("circle", {
			cx: 8,
			cy: 8,
			r: 8,
			fill: be[t] ?? "#8a929c"
		}), /* @__PURE__ */ B("text", {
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
		if (t <= 1) return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 16 16",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("circle", {
				cx: 8,
				cy: 8,
				r: 8,
				fill: "#989fa8"
			}), /* @__PURE__ */ B("path", {
				d: "M8 4.6V8L10.6 9.6",
				fill: "none",
				stroke: "#fff",
				strokeWidth: 1.5,
				strokeLinecap: "round",
				strokeLinejoin: "round"
			})]
		});
		if (t >= 7) return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 16 16",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("circle", {
				cx: 8,
				cy: 8,
				r: 8,
				fill: "#1fa55e"
			}), /* @__PURE__ */ B("path", {
				d: "M4.6 8.3L7.1 10.7L11.5 5.8",
				fill: "none",
				stroke: "#fff",
				strokeWidth: 1.8,
				strokeLinecap: "round",
				strokeLinejoin: "round"
			})]
		});
		let e = we[t - 1] ?? .5;
		return /* @__PURE__ */ V("svg", {
			viewBox: "0 0 16 16",
			"aria-hidden": "true",
			children: [/* @__PURE__ */ B("circle", {
				cx: 8,
				cy: 8,
				r: 6.4,
				fill: "none",
				stroke: "#cfd5dc",
				strokeWidth: 2.4
			}), /* @__PURE__ */ B("circle", {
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
	return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 16 16",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ B("circle", {
			cx: 8,
			cy: 8,
			r: 8,
			fill: xe[t] ?? "#8a929c"
		}), /* @__PURE__ */ B("path", {
			d: "M5.1 4.2V11.8M5.1 4.4C6.7 3.2 8.1 5.2 10.7 4.1V8.2C8.1 9.3 6.7 7.3 5.1 8.5",
			fill: "none",
			stroke: "#fff",
			strokeWidth: 1.35,
			strokeLinecap: "round",
			strokeLinejoin: "round"
		})]
	});
}
function xt({ board: t, elements: n, isZh: r, initialView: i = "root", onClose: a }) {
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
	}, l = Be(t, n), u = Ve(t, n), d = Ge(t, n), f = Ue(t, n), p = Qe(n), m = n.some((e) => Ae(e)), h = ge.find((e) => e.key === l), g = _e.find((e) => e.key === d), _ = ve.find((e) => e.key === f);
	return o === "layout" ? /* @__PURE__ */ V(z, { children: [/* @__PURE__ */ B("div", {
		className: "lakex-mind-menu__heading",
		children: c.structure
	}), /* @__PURE__ */ B("div", {
		className: "lakex-mind-layout-grid",
		role: "group",
		"aria-label": c.structure,
		children: u.map((e) => {
			let i = l === e.key;
			return /* @__PURE__ */ B("button", {
				type: "button",
				role: "menuitemradio",
				"aria-checked": i,
				"aria-label": r ? e.zh : e.en,
				title: r ? e.zh : e.en,
				"data-mind-layout": e.key,
				"data-active": i ? "true" : void 0,
				onClick: () => {
					He(t, n, e.key), a();
				},
				children: /* @__PURE__ */ B(_t, { kind: e.key })
			}, e.key);
		})
	})] }) : o === "branch" ? /* @__PURE__ */ V(z, { children: [/* @__PURE__ */ B("div", {
		className: "lakex-mind-menu__heading",
		children: c.branch
	}), _e.map((e) => {
		let i = d === e.key;
		return /* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitemradio",
			"aria-checked": i,
			"data-mind-branch": e.key,
			"data-active": i ? "true" : void 0,
			onClick: () => {
				Ke(t, n, e.key), a();
			},
			children: [/* @__PURE__ */ V("span", {
				className: "lakex-mind-menu__option",
				children: [/* @__PURE__ */ B("span", {
					className: "lakex-mind-menu__glyph",
					children: /* @__PURE__ */ B(vt, { kind: e.key })
				}), /* @__PURE__ */ B("span", { children: r ? e.zh : e.en })]
			}), i ? /* @__PURE__ */ B("kbd", { children: "✓" }) : null]
		}, e.key);
	})] }) : o === "shape" ? /* @__PURE__ */ V(z, { children: [/* @__PURE__ */ B("div", {
		className: "lakex-mind-menu__heading",
		children: c.shape
	}), ve.map((e) => {
		let i = f === e.key;
		return /* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitemradio",
			"aria-checked": i,
			"data-mind-shape": e.key,
			"data-active": i ? "true" : void 0,
			onClick: () => {
				We(t, n, e.key), a();
			},
			children: [/* @__PURE__ */ V("span", {
				className: "lakex-mind-menu__option",
				children: [/* @__PURE__ */ B("span", {
					className: "lakex-mind-menu__glyph",
					children: /* @__PURE__ */ B(yt, { kind: e.key })
				}), /* @__PURE__ */ B("span", { children: r ? e.zh : e.en })]
			}), i ? /* @__PURE__ */ B("kbd", { children: "✓" }) : null]
		}, e.key);
	})] }) : o === "markers" ? /* @__PURE__ */ V(z, { children: [Te.map((e) => {
		let i = r ? e.zh : e.en, o = qe(n, e.kind);
		return /* @__PURE__ */ V("div", {
			className: "lakex-mind-marker-group",
			children: [/* @__PURE__ */ B("div", {
				className: "lakex-mind-menu__heading",
				children: i
			}), /* @__PURE__ */ B("div", {
				className: "lakex-mind-marker-grid",
				role: "group",
				"aria-label": i,
				children: ye.map((i) => {
					let s = o === i;
					return /* @__PURE__ */ B("button", {
						type: "button",
						role: "menuitemcheckbox",
						"aria-checked": s,
						"aria-label": Me(e.kind, i, r),
						title: Me(e.kind, i, r),
						"data-mind-marker-kind": e.kind,
						"data-mind-marker-value": i,
						"data-active": s ? "true" : void 0,
						onClick: () => {
							Ye(t, n, e.kind, i), a();
						},
						children: /* @__PURE__ */ B(bt, {
							kind: e.kind,
							value: i
						})
					}, i);
				})
			})]
		}, e.kind);
	}), m ? /* @__PURE__ */ B("button", {
		type: "button",
		role: "menuitem",
		"data-mind-action": "clear-markers",
		onClick: () => {
			Xe(t, n), a();
		},
		children: /* @__PURE__ */ B("span", { children: c.clearMarkers })
	}) : null] }) : /* @__PURE__ */ V(z, { children: [
		/* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitem",
			"data-mind-nav": "layout",
			onClick: () => s("layout"),
			children: [/* @__PURE__ */ B("span", { children: c.structure }), /* @__PURE__ */ V("kbd", { children: [h ? r ? h.zh : h.en : "", " ›"] })]
		}),
		/* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitem",
			"data-mind-nav": "branch",
			onClick: () => s("branch"),
			children: [/* @__PURE__ */ B("span", { children: c.branch }), /* @__PURE__ */ V("kbd", { children: [g ? r ? g.zh : g.en : "", " ›"] })]
		}),
		/* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitem",
			"data-mind-nav": "shape",
			onClick: () => s("shape"),
			children: [/* @__PURE__ */ B("span", { children: c.shape }), /* @__PURE__ */ V("kbd", { children: [_ ? r ? _.zh : _.en : "", " ›"] })]
		}),
		/* @__PURE__ */ V("button", {
			type: "button",
			role: "menuitem",
			"data-mind-nav": "markers",
			onClick: () => s("markers"),
			children: [/* @__PURE__ */ B("span", { children: c.markers }), /* @__PURE__ */ V("kbd", { children: [je(n[0], r), " ›"] })]
		}),
		/* @__PURE__ */ B("div", { className: "lakex-board-context-menu__divider" }),
		/* @__PURE__ */ B("button", {
			type: "button",
			role: "menuitem",
			"data-mind-action": "add-abstract",
			disabled: !p,
			title: p ? void 0 : r ? "请选中尚未概括的普通节点（不能是根 / 已有概要的节点）" : "Select nodes that do not already belong to a summary",
			onClick: () => {
				$e(t, n), a();
			},
			children: /* @__PURE__ */ B("span", { children: c.addAbstract })
		})
	] });
}
// src/cards/DrawingBoard/LakexMindMapFloatingToolbar.tsx
function St() {
	return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.6,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: /* @__PURE__ */ B("path", { d: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" })
	});
}
function Ct() {
	return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.6,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: [/* @__PURE__ */ B("path", { d: "M10 4c-2.5 0-2 3-2 5 0 1.4-1 3-3 3 2 0 3 1.6 3 3 0 2-0.5 5 2 5" }), /* @__PURE__ */ B("path", { d: "M14 12h6" })]
	});
}
function wt() {
	return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.8,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: /* @__PURE__ */ B("path", { d: "M5 6h14M12 6v13M9 19h6" })
	});
}
function Tt() {
	return /* @__PURE__ */ V("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.6,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		children: [
			/* @__PURE__ */ B("circle", {
				cx: "10.5",
				cy: "10.5",
				r: "7"
			}),
			/* @__PURE__ */ B("path", { d: "M7.4 12.4c1 1.6 2.4 2.4 4.1 2.4 1.1 0 2.1-.3 2.9-.9" }),
			/* @__PURE__ */ B("circle", {
				cx: "8.3",
				cy: "8.8",
				r: "0.8",
				fill: "currentColor",
				stroke: "none"
			}),
			/* @__PURE__ */ B("circle", {
				cx: "12.5",
				cy: "8.8",
				r: "0.8",
				fill: "currentColor",
				stroke: "none"
			}),
			/* @__PURE__ */ B("path", { d: "M19.5 15.5v6M16.5 18.5h6" })
		]
	});
}
function Et({ align: e }) {
	return /* @__PURE__ */ B("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.6,
		strokeLinecap: "round",
		children: e === "center" ? /* @__PURE__ */ B("path", { d: "M4 6h16M7 12h10M5.5 18h13" }) : e === "right" ? /* @__PURE__ */ B("path", { d: "M4 6h16M8 12h12M6 18h14" }) : /* @__PURE__ */ B("path", { d: "M4 6h16M4 12h12M4 18h14" })
	});
}
function Dt({ board: t, elements: n, isZh: r, onClose: i, onRefresh: a }) {
	let o = tt(n) ?? 14, [s, c] = e.useState(String(o));
	e.useEffect(() => {
		c(String(o));
	}, [o]);
	let l = () => {
		window.setTimeout(a, 0), window.setTimeout(a, 60);
	}, u = nt(n), d = st(n), f = [
		"bold",
		"italic",
		"strike",
		"underline"
	], p = {
		bold: "B",
		italic: "I",
		strike: "S",
		underline: "U"
	}, m = (e) => {
		let r = Math.max(8, Math.min(78, Math.round(e)));
		c(String(r)), at(t, n, r), l();
	}, h = () => {
		let e = Number(s);
		Number.isFinite(e) && e >= 8 && e <= 78 ? m(e) : c(String(o));
	};
	return /* @__PURE__ */ V("div", {
		className: "lakex-mind-textstyle",
		role: "menu",
		"aria-label": r ? "文字样式" : "Text style",
		children: [
			/* @__PURE__ */ B("div", {
				className: "lakex-mind-textstyle__marks",
				children: f.map((e) => /* @__PURE__ */ B("button", {
					type: "button",
					className: "lakex-mind-textstyle__mark",
					"data-mind-text-mark": e,
					"data-active": rt(n, e) ? "true" : void 0,
					"aria-label": e === "bold" ? r ? "加粗" : "Bold" : e === "italic" ? r ? "斜体" : "Italic" : e === "strike" ? r ? "删除线" : "Strikethrough" : r ? "下划线" : "Underline",
					onClick: () => {
						ot(t, n, e), l();
					},
					children: p[e]
				}, e))
			}),
			/* @__PURE__ */ B("div", {
				className: "lakex-mind-textstyle__divider",
				"aria-hidden": "true"
			}),
			/* @__PURE__ */ V("div", {
				className: "lakex-mind-textstyle__controls",
				children: [
					/* @__PURE__ */ V("div", {
						className: "lakex-mind-textstyle__size",
						children: [
							/* @__PURE__ */ B("input", {
								className: "lakex-mind-textstyle__size-input",
								type: "number",
								min: 8,
								max: 78,
								step: 1,
								value: s,
								"aria-label": r ? "字号" : "Font size",
								"data-mind-text-size-input": "true",
								onChange: (e) => {
									let r = e.target.value;
									c(r);
									let i = Number(r);
									r !== "" && Number.isFinite(i) && i >= 8 && i <= 78 && (at(t, n, i), l());
								},
								onBlur: h,
								onKeyDown: (e) => {
									e.key === "Enter" && (e.preventDefault(), e.stopPropagation(), h(), e.currentTarget.blur());
								}
							}),
							/* @__PURE__ */ B("span", {
								className: "lakex-mind-textstyle__size-unit",
								children: "px"
							}),
							/* @__PURE__ */ V("div", {
								className: "lakex-mind-textstyle__stepper",
								children: [/* @__PURE__ */ B("button", {
									type: "button",
									className: "lakex-mind-textstyle__stepper-button",
									"aria-label": "字号 +",
									"data-mind-text-size-step": "up",
									onClick: () => m(o + 1),
									children: /* @__PURE__ */ B("svg", {
										viewBox: "0 0 16 16",
										"aria-hidden": "true",
										children: /* @__PURE__ */ B("path", {
											d: "M4 10L8 6L12 10",
											fill: "none",
											stroke: "currentColor",
											strokeWidth: "1.5",
											strokeLinecap: "round",
											strokeLinejoin: "round"
										})
									})
								}), /* @__PURE__ */ B("button", {
									type: "button",
									className: "lakex-mind-textstyle__stepper-button",
									"aria-label": "字号 -",
									"data-mind-text-size-step": "down",
									onClick: () => m(o - 1),
									children: /* @__PURE__ */ B("svg", {
										viewBox: "0 0 16 16",
										"aria-hidden": "true",
										children: /* @__PURE__ */ B("path", {
											d: "M4 6L8 10L12 6",
											fill: "none",
											stroke: "currentColor",
											strokeWidth: "1.5",
											strokeLinecap: "round",
											strokeLinejoin: "round"
										})
									})
								})]
							})
						]
					}),
					/* @__PURE__ */ B("button", {
						type: "button",
						className: "lakex-mind-textstyle__text-color",
						"data-mind-text-color-trigger": "true",
						"aria-label": r ? "文字颜色" : "Text color",
						title: r ? "文字颜色" : "Text color",
						onClick: () => {
							jt("font", r), i();
						},
						children: /* @__PURE__ */ B("span", {
							className: "lakex-mind-textstyle__text-color-glyph",
							style: { color: u ?? void 0 },
							children: "A"
						})
					}),
					/* @__PURE__ */ B("button", {
						type: "button",
						className: "lakex-mind-textstyle__align",
						"data-mind-text-align-cycle": "true",
						"data-mind-text-align": d,
						"aria-label": r ? `对齐：${d === "left" ? "左对齐" : d === "center" ? "居中" : "右对齐"}` : `Align: ${d}`,
						title: r ? "切换对齐" : "Toggle alignment",
						onClick: () => {
							ct(t, n, d === "left" ? "center" : d === "center" ? "right" : "left"), l();
						},
						children: /* @__PURE__ */ B(Et, { align: d })
					})
				]
			})
		]
	});
}
var Ot = 0, kt = {
	font: ["字体颜色", "Font Color"],
	stroke: ["边框", "Stroke"],
	fill: ["填充颜色", "Fill Color"]
};
function At(e) {
	let t = document.querySelectorAll(".popup-toolbar .property-button");
	for (let n of t) if (e.includes(n.getAttribute("aria-label") ?? "")) return n;
	return null;
}
function jt(e, t) {
	let n = kt[e], r = At([t ? n[0] : n[1]]) ?? At(n);
	r && (Ot = Date.now(), r.dataset.lakexColorTrigger = "1", r.style.display = "inline-flex", r.dispatchEvent(new PointerEvent("pointerup", { bubbles: !0 })));
}
function Mt(e) {
	let t = document.querySelector(".popup-toolbar-more-options-menu");
	if (!t || t.querySelector("[data-lakex-mind-more-link]")) return;
	let n = t.querySelector(".menu-container") ?? t, r = document.createElement("button");
	r.type = "button", r.className = "menu-item menu-item-base", r.setAttribute("aria-label", e ? "链接" : "Link"), r.title = e ? "链接" : "Link", r.dataset.lakexMindMoreLink = "true";
	let i = document.createElement("div");
	i.className = "menu-item__text", i.textContent = e ? "链接" : "Link", r.append(i), r.addEventListener("click", () => {
		At(["更多选项", "More Options"])?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: !0 })), window.setTimeout(() => {
			let e = At(["链接", "Insert Link"]);
			e?.dispatchEvent(new PointerEvent("pointerup", { bubbles: !0 })), window.setTimeout(() => e?.dispatchEvent(new PointerEvent("pointerup", { bubbles: !0 })), 80);
		}, 60);
	}), n.appendChild(r);
}
function Nt(e, t) {
	if (t.key !== "Enter" || t.isComposing || t.keyCode === 229 || !a.hasBeenTextEditing(e) || t.altKey) return !1;
	let n = (ze(e) ?? []).flatMap((e) => D(e)).find((e) => e.isEditing);
	return n ? t.metaKey || t.ctrlKey ? (t.preventDefault(), t.stopPropagation(), n.editor.insertBreak(), !0) : !t.shiftKey && (t.preventDefault(), t.stopPropagation(), n.exitCallback?.(), !0) : !1;
}
function Pt(e) {
	let t = 1e400, n = -1e400, r = 1e400, i = -1e400;
	for (let a of e) try {
		let e = o.getElementG(a), s = (e?.querySelector?.(".plait-text-container") ?? e)?.getBoundingClientRect();
		if (!s || !s.width && !s.height) continue;
		t = Math.min(t, s.left), n = Math.max(n, s.right), r = Math.min(r, s.top), i = Math.max(i, s.bottom);
	} catch {}
	return !Number.isFinite(t) || !Number.isFinite(r) ? null : {
		cx: (t + n) / 2,
		top: r,
		bottom: i,
		left: t,
		right: n
	};
}
function Ft(e, t, n) {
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
function It(e) {
	let t = document.querySelector(".color-select-item");
	if (!t) return;
	let n = t.closest(".island.plait-board-attached")?.parentElement;
	if (!n || n.dataset.lakexSidePlaced === "1") return;
	let r = Pt(e);
	if (!r) return;
	let i = n.getBoundingClientRect();
	if (!i.width || !i.height) return;
	let a = Ft(r, i.width, i.height);
	a && (n.style.setProperty("translate", `${a.left - i.left}px ${a.top - i.top}px`), n.dataset.lakexSidePlaced = "1");
}
function Lt(e, t, n) {
	let r = Pt(n);
	if (!r) return;
	let i = e.getBoundingClientRect();
	if (!i.width) return;
	let a = e.offsetParent?.getBoundingClientRect() ?? {
		left: 0,
		top: 0
	}, o = (t ?? e.parentElement)?.getBoundingClientRect(), s = r.cx - i.width / 2;
	o && (s = Math.min(Math.max(s, o.left + 8), Math.max(o.left + 8, o.right - i.width - 8)));
	let c = r.top - 52;
	o && c < o.top + 4 && (c = r.bottom + 12), o && (c = Math.min(c, Math.max(o.top + 4, o.bottom - i.height - 4)));
	let l = `translate(${(s - a.left).toFixed(2)}px, ${(c - a.top).toFixed(2)}px)`;
	e.style.transform !== l && (e.style.transform = l);
}
function Rt({ board: t, isZh: n, dark: r, rootRef: i }) {
	let [a, s] = e.useState(null), [c, l] = e.useState(null), [u, d] = e.useState(null), [m, h] = e.useState(null), [g, _] = e.useState(null), v = e.useRef(null);
	v.current = a;
	let y = e.useCallback(() => {
		if (!t) return;
		let e = ze(t);
		if (e) {
			let n = /* @__PURE__ */ new Map(), r = (e) => {
				for (let t of e) {
					let e = t;
					e && typeof e.id == "string" && n.set(e.id, e), Array.isArray(e?.children) && r(e.children);
				}
			};
			r(t.children ?? []);
			let i = e, a = i.map((e) => n.get(e.id) ?? e);
			a.some((e, t) => e !== i[t]) && (p(t), f(t, a), e = a);
		}
		v.current = e, s(e), d((t) => t && t.length ? e : t);
	}, [t]);
	e.useEffect(() => {
		if (!t) return;
		let e = "", r = () => {
			let r = ze(t), a = r ? r.map((e) => e.id).join("|") : "";
			a !== e && (e = a, s(r));
			let o = i.current;
			o && (r && r.length ? o.setAttribute("data-lakex-mind-context", "true") : o.removeAttribute("data-lakex-mind-context"));
			let c = o?.querySelector(".popup-toolbar .stack_horizontal") ?? null;
			if (l((e) => e === c ? e : c), r && r.length) {
				let e = c?.closest(".popup-toolbar");
				e && Lt(e, o, r);
			}
			Mt(n), r && r.length && It(r), !document.querySelector(".color-select-item") && Date.now() - Ot > 500 && document.querySelectorAll("[data-lakex-color-trigger=\"1\"]").forEach((e) => {
				e.style.removeProperty("display"), delete e.dataset.lakexColorTrigger;
			});
		}, a = new MutationObserver(r);
		i.current && a.observe(i.current, {
			childList: !0,
			subtree: !0
		});
		let o = window.setInterval(r, 150);
		return r(), () => {
			a.disconnect(), window.clearInterval(o);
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
	let b = e.useCallback(() => {
		h(null), d(null);
	}, []);
	if (e.useEffect(() => {
		if (!t) return;
		let e = (e) => {
			if (e.target?.closest?.(".lakex-mind-toolbar, .lakex-mind-toolbar-panel, .lakex-mind-marker-edit, .popup-toolbar-more-options-menu")) {
				if (e.type === "pointerdown" || e.type === "mousedown") {
					let e = ze(t);
					e && e.length && d(e);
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
				let e = o.getElementG(n.element)?.getBoundingClientRect();
				e && (r = e.left + e.width / 2, i = e.bottom);
			} catch {}
			_({
				element: n.element,
				kind: n.kind,
				value: n.value ?? 0,
				left: Math.max(8, Math.min(r, window.innerWidth - 8)),
				top: Math.min(window.innerHeight - 64, i + 8)
			});
		};
		return window.addEventListener(pe, e), () => window.removeEventListener(pe, e);
	}, [t]), e.useEffect(() => {
		if (!g || !t) return;
		let e = (e) => {
			e.key === "Escape" ? _(null) : (e.key === "Delete" || e.key === "Backspace") && (e.preventDefault(), Ye(t, [g.element], g.kind, g.value), _(null));
		}, n = (e) => {
			e.target?.closest?.(".lakex-mind-marker-edit, .lakex-mind-marker-emoji") || _(null);
		};
		return document.addEventListener("pointerdown", n, !0), document.addEventListener("keydown", e, !0), () => {
			document.removeEventListener("pointerdown", n, !0), document.removeEventListener("keydown", e, !0);
		};
	}, [g, t]), e.useEffect(() => {
		if (!m) return;
		let e = (e) => {
			e.target?.closest?.(".lakex-mind-toolbar-panel, .lakex-mind-toolbar") || b();
		}, t = (e) => {
			e.key === "Escape" && b();
		};
		return document.addEventListener("pointerdown", e, !0), document.addEventListener("keydown", t, !0), () => {
			document.removeEventListener("pointerdown", e, !0), document.removeEventListener("keydown", t, !0);
		};
	}, [m, b]), e.useEffect(() => {
		if (!t) return;
		let e = (e) => {
			Nt(t, e);
		};
		return window.addEventListener("keydown", e, !0), () => window.removeEventListener("keydown", e, !0);
	}, [t]), !t) return null;
	let x = a && a.length ? a : null, S = u ?? x, C = (e, t) => n ? e : t, w = Qe(x ?? []), T = () => {
		let e = ze(t);
		e && e.length && d(e);
	}, E = (e, n) => {
		let r = ze(t) ?? v.current ?? u;
		if (!r || !r.length) return;
		d(r);
		let i = n.currentTarget.getBoundingClientRect(), a = e === "text-style" ? 252 : 208, o = Math.max(8, Math.min(i.left + i.width / 2 - a / 2, window.innerWidth - a - 8)), s = Math.min(window.innerHeight - 320, i.bottom + 6), c = Pt(r), l = c ? Ft(c, a, e === "text-style" ? 92 : 132) : null;
		l && (o = l.left, s = l.top), h({
			view: e,
			left: o,
			top: s
		});
	}, D = x ? Be(t, x) : null, ee = x ? Ge(t, x) : null, O = x ? Ue(t, x) : null, k = x && c ? H(/* @__PURE__ */ V("div", {
		className: "lakex-mind-toolbar",
		"data-lakex-mind-toolbar": "true",
		"data-theme": r ? "dark" : "light",
		role: "toolbar",
		"aria-label": C("思维导图工具条", "Mind map toolbar"),
		onContextMenu: (e) => {
			e.preventDefault(), e.stopPropagation();
		},
		children: [
			/* @__PURE__ */ B("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "layout",
				"data-tooltip": C("结构", "Structure"),
				"aria-label": C("结构", "Structure"),
				onPointerDown: T,
				onClick: (e) => E("layout", e),
				children: /* @__PURE__ */ B(_t, { kind: D ?? "standard" })
			}),
			/* @__PURE__ */ B("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "branch",
				"data-tooltip": C("分支", "Branch"),
				"aria-label": C("分支", "Branch"),
				onPointerDown: T,
				onClick: (e) => E("branch", e),
				children: /* @__PURE__ */ B(vt, { kind: ee ?? "bight" })
			}),
			/* @__PURE__ */ B("span", {
				className: "lakex-mind-toolbar__sep",
				"aria-hidden": "true"
			}),
			/* @__PURE__ */ B("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "shape",
				"data-tooltip": C("节点形状", "Node shape"),
				"aria-label": C("节点形状", "Node shape"),
				onPointerDown: T,
				onClick: (e) => E("shape", e),
				children: /* @__PURE__ */ B(yt, { kind: O ?? "round-rectangle" })
			}),
			/* @__PURE__ */ B("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "text-style",
				"data-tooltip": C("文字样式", "Text style"),
				"aria-label": C("文字样式", "Text style"),
				onPointerDown: T,
				onClick: (e) => E("text-style", e),
				children: /* @__PURE__ */ B(wt, {})
			}),
			/* @__PURE__ */ B("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "markers",
				"data-tooltip": C("添加标记", "Add marker"),
				"aria-label": C("添加标记", "Add marker"),
				onPointerDown: T,
				onClick: (e) => E("markers", e),
				children: /* @__PURE__ */ B(Tt, {})
			}),
			w && /* @__PURE__ */ V(z, { children: [/* @__PURE__ */ B("span", {
				className: "lakex-mind-toolbar__sep",
				"aria-hidden": "true"
			}), /* @__PURE__ */ B("button", {
				type: "button",
				className: "lakex-mind-toolbar__btn",
				"data-mind-toolbar-action": "abstract",
				"data-tooltip": C("添加概要", "Add summary"),
				"aria-label": C("添加概要", "Add summary"),
				onPointerDown: T,
				onClick: () => {
					S && Qe(S) && ($e(t, S), b(), y());
				},
				children: /* @__PURE__ */ B(Ct, {})
			})] })
		]
	}), c) : null, A = g && t ? H(/* @__PURE__ */ V("div", {
		className: "lakex-mind-marker-edit",
		"data-mind-marker-edit": "true",
		"data-theme": r ? "dark" : "light",
		role: "menu",
		"aria-label": C("更换标记", "Change marker"),
		style: {
			left: g.left,
			top: g.top,
			transform: "translateX(-50%)"
		},
		onContextMenu: (e) => {
			e.preventDefault(), e.stopPropagation();
		},
		children: [
			ye.map((e) => {
				let r = e === g.value;
				return /* @__PURE__ */ B("button", {
					type: "button",
					className: "lakex-mind-marker-edit__choice",
					role: "menuitemradio",
					"aria-checked": r,
					"aria-label": Me(g.kind, e, n),
					title: Me(g.kind, e, n),
					"data-mind-marker-edit-value": e,
					"data-active": r ? "true" : void 0,
					onClick: () => {
						e !== g.value && Ye(t, [g.element], g.kind, e), _(null);
					},
					children: /* @__PURE__ */ B(bt, {
						kind: g.kind,
						value: e
					})
				}, e);
			}),
			/* @__PURE__ */ B("span", {
				className: "lakex-mind-marker-edit__divider",
				"aria-hidden": "true"
			}),
			/* @__PURE__ */ B("button", {
				type: "button",
				className: "lakex-mind-marker-edit__delete",
				"data-mind-marker-edit-delete": "true",
				"aria-label": C("删除标记", "Delete marker"),
				title: C("删除标记", "Delete marker"),
				onClick: () => {
					Ye(t, [g.element], g.kind, g.value), _(null);
				},
				children: /* @__PURE__ */ B(St, {})
			})
		]
	}), document.body) : null, j = m && S ? H(/* @__PURE__ */ B("div", {
		className: "lakex-board-context-menu lakex-board-context-menu--mind lakex-mind-toolbar-panel",
		role: "menu",
		"aria-label": C("思维导图", "Mind map"),
		"data-theme": r ? "dark" : "light",
		style: {
			left: m.left,
			top: m.top
		},
		"data-panel-view": m.view,
		onContextMenu: (e) => {
			e.preventDefault(), e.stopPropagation();
		},
		children: m.view === "text-style" ? /* @__PURE__ */ B(Dt, {
			board: t,
			elements: S,
			isZh: n,
			onClose: b,
			onRefresh: y
		}) : /* @__PURE__ */ B(xt, {
			board: t,
			elements: S,
			isZh: n,
			initialView: m.view,
			onClose: b
		}, m.view)
	}), document.body) : null;
	return /* @__PURE__ */ V(z, { children: [
		k,
		j,
		A
	] });
}
// src/cards/DrawingBoard/materialTemplates.ts
var zt = {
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
	fill: zt[o].fill,
	strokeColor: zt[o].stroke,
	strokeWidth: 1.5
}, {
	"font-size": s,
	color: "#273142"
}), Y = (e, t, n = "#697586", r = O.arrow) => P(k.straight, [e, t], { marker: O.none }, { marker: r }, void 0, {
	strokeColor: n,
	strokeWidth: 1.5
}), Bt = (e, t, n, r) => ne(A.text, [[e, t], [e + n, t + 26]], r, void 0, {
	"font-size": "14",
	color: "#273142"
}), X = (e, t, n) => e === "zh-CN" ? t : n, Vt = [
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
			], r = [Bt(-250, -120, 200, X(e, "产品里程碑", "Product milestones")), Y([-210, 10], [245, 10], "#94A3B8", O.arrow)];
			return t.forEach((e, t) => {
				let i = -230 + t * 145;
				r.push(J(A.ellipse, i, -12, 44, 44, "", n[t]), J(A.roundRectangle, i - 35, 62, 114, 48, e, n[t], "12"), Y([i + 22, 32], [i + 22, 62], "#94A3B8", O.none));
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
				n.push(Bt(-280, o + 20, 90, e)), r.forEach((e, r) => {
					let s = -155 + r * 150;
					n.push(J(A.roundRectangle, s, o, 120, 54, e, i, "11")), a < t.length - 1 && n.push(Y([s + 60, o + 54], [s + 60, o + 81], "#8993A4"));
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
				r.push(J(A.roundRectangle, a, -30, 125, 60, e, n[i], "11")), i < t.length - 1 && r.push(Y([a + 125, 0], [a + 170, 0]));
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
			], r = [Bt(-300, -110, 240, X(e, "CI/CD 发布流水线", "CI/CD pipeline"))];
			return t.forEach((e, i) => {
				let a = -290 + i * 195;
				r.push(J(M.process, a, -15, 145, 60, e, n[i], "11")), i < t.length - 1 && r.push(Y([a + 145, 15], [a + 195, 15]));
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
				J(A.rectangle, -300, -54, 130, 108, t, "blue", "11"),
				J(A.rectangle, -65, -54, 130, 108, n, "purple", "11"),
				J(A.rectangle, 170, -54, 130, 108, r, "green", "11"),
				Y([-170, 0], [-65, 0], "#7A8699", O.none),
				Y([65, 0], [170, 0], "#7A8699", O.none)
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
			], i = [J(A.roundRectangle, -75, -155, 150, 56, t, "indigo")];
			return n.forEach((e, t) => {
				let n = -300 + t * 165;
				i.push(J(A.roundRectangle, n, 20, 130, 52, e, r[t], "11"), Y([0, -99], [n + 65, 20]));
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
				J(M.terminal, -70, -155, 140, 52, t, "orange"),
				J(M.decision, -75, -55, 150, 82, X(e, "是否可复现？", "Reproducible?"), "yellow", "11"),
				Y([0, -103], [0, -55])
			];
			return n.forEach((e, t) => {
				let n = -260 + t * 190;
				r.push(J(A.roundRectangle, n, 100, 140, 50, e, [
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
			], r = [J(A.ellipse, -72, -42, 144, 84, t, "yellow")];
			return n.forEach(([e, t, n, i]) => {
				r.push(J(A.roundRectangle, e, t, 135, 54, n, i), Y([e < 0 ? e + 135 : e, t < 0 ? t + 54 : t], [e < 0 ? -62 : 62, t < 0 ? -25 : 25], "#8993A4", O.none));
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
			], r = [J(A.ellipse, -86, -34, 172, 68, t, "yellow")];
			return n.forEach((e, t) => {
				let n = -280 + t * 190;
				r.push(J(A.roundRectangle, n, 100, 140, 52, e, [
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
			], r = [J(A.roundRectangle, -70, -170, 140, 52, t, "blue")];
			return n.forEach((e, t) => {
				let n = -260 + t * 190;
				r.push(J(A.roundRectangle, n, -30, 140, 52, e, "purple"), Y([0, -118], [n + 70, -30]));
			}), r.push(J(M.database, -70, 100, 140, 58, X(e, "数据库", "Database"), "green")), n.forEach((e, t) => {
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
				return [J(M.process, r, -30, 150, 60, e, n === 3 ? "green" : "gray"), ...n < t.length - 1 ? [Y([r + 150, 0], [r + 200, 0])] : []];
			});
		}
	}
], Ht = "lakex-drawnix-custom-materials-v1", Ut = [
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
], Wt = (e) => JSON.parse(JSON.stringify(e)), Gt = (e) => !e || typeof e != "object" ? "" : "text" in e && typeof e.text == "string" ? e.text : "children" in e && Array.isArray(e.children) ? e.children.map(Gt).join("") : "", Kt = (e) => {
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
function qt({ element: e }) {
	let [t, n] = e.points, r = Math.min(t[0], n[0]), i = Math.min(t[1], n[1]), a = Math.abs(n[0] - t[0]), o = Math.abs(n[1] - t[1]), s = r + a / 2, c = i + o / 2, l = e.fill && e.fill !== "none" ? e.fill : "#fff", u = e.strokeColor || "#718096", d = Gt(e.text), f = {
		fill: l,
		stroke: u,
		strokeWidth: e.strokeWidth || 1.5
	}, p;
	if (e.shape === A.ellipse) p = /* @__PURE__ */ B("ellipse", {
		cx: s,
		cy: c,
		rx: a / 2,
		ry: o / 2,
		...f
	});
	else if (e.shape === A.diamond || e.shape === M.decision) p = /* @__PURE__ */ B("path", {
		d: `M ${s} ${i} L ${r + a} ${c} L ${s} ${i + o} L ${r} ${c} Z`,
		...f
	});
	else if (e.shape === A.triangle) p = /* @__PURE__ */ B("path", {
		d: `M ${s} ${i} L ${r + a} ${i + o} L ${r} ${i + o} Z`,
		...f
	});
	else {
		let t = e.shape === A.roundRectangle || e.shape === M.terminal;
		p = /* @__PURE__ */ B("rect", {
			x: r,
			y: i,
			width: a,
			height: o,
			rx: t ? Math.min(o / 2, 14) : 2,
			...f
		});
	}
	return /* @__PURE__ */ V("g", { children: [p, d && /* @__PURE__ */ B("text", {
		x: s,
		y: c,
		fill: "#344054",
		fontSize: Math.max(10, Math.min(14, o * .25)),
		textAnchor: "middle",
		dominantBaseline: "central",
		children: d.length > 18 ? `${d.slice(0, 17)}…` : d
	})] });
}
function Jt({ elements: e }) {
	let t = Kt(e);
	return /* @__PURE__ */ V("svg", {
		className: "lakex-material-card__preview",
		viewBox: `${t.x} ${t.y} ${t.width} ${t.height}`,
		preserveAspectRatio: "xMidYMid meet",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ B("defs", { children: /* @__PURE__ */ B("marker", {
			id: "lakex-material-preview-arrow",
			markerWidth: "7",
			markerHeight: "7",
			refX: "6",
			refY: "3.5",
			orient: "auto",
			children: /* @__PURE__ */ B("path", {
				d: "M0,0 L7,3.5 L0,7 Z",
				fill: "#7A8699"
			})
		}) }), e.map((e) => {
			if (e.type === "geometry") return /* @__PURE__ */ B(qt, { element: e }, e.id);
			let t = e;
			return !Array.isArray(t.points) || t.points.length < 2 ? null : /* @__PURE__ */ B("polyline", {
				points: t.points.map((e) => e.join(",")).join(" "),
				fill: "none",
				stroke: t.strokeColor || "#7A8699",
				strokeWidth: t.strokeWidth || 1.5,
				markerEnd: t.target?.marker && t.target.marker !== "none" ? "url(#lakex-material-preview-arrow)" : void 0
			}, e.id);
		})]
	});
}
var Yt = () => /* @__PURE__ */ V("svg", {
	viewBox: "0 0 24 24",
	"aria-hidden": "true",
	children: [
		/* @__PURE__ */ B("path", { d: "M5 13.5h12.5v6H5z" }),
		/* @__PURE__ */ B("path", { d: "m7 13.5 3.1-5 3.2 5M16.5 4.5v4M14.5 6.5h4M19 10.5v2M18 11.5h2" }),
		/* @__PURE__ */ B("circle", {
			cx: "6.5",
			cy: "7",
			r: "1.5"
		})
	]
}), Xt = () => /* @__PURE__ */ B("svg", {
	viewBox: "0 0 24 24",
	"aria-hidden": "true",
	children: /* @__PURE__ */ B("path", { d: "M5 5l14 14M19 5 5 19" })
}), Zt = () => {
	if (typeof window > "u") return [];
	try {
		let e = JSON.parse(window.localStorage.getItem(Ht) || "[]");
		return Array.isArray(e) ? e : [];
	} catch {
		return [];
	}
}, Qt = (e) => {
	if (typeof window < "u") try {
		window.localStorage.setItem(Ht, JSON.stringify(e));
	} catch {}
}, $t = {
	async load() {
		return Zt();
	},
	async save({ name: e, elements: t, width: n, height: r }) {
		let i = Zt(), a = {
			id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
			name: e,
			createdAt: Date.now(),
			elements: t,
			...n === void 0 ? {} : { width: n },
			...r === void 0 ? {} : { height: r }
		};
		return Qt([a, ...i]), a;
	},
	async remove(e) {
		Qt(Zt().filter((t) => t.id !== e));
	}
}, en = e.forwardRef(function({ board: t, locale: n, dark: r, toolbarHost: o, onOpen: l, materialStorage: f }, h) {
	let g = f ?? $t, [_, x] = e.useState(!1), [S, w] = e.useState("recommended"), [T, E] = e.useState("hot"), [D, O] = e.useState([]), [k, A] = e.useState(null), [j, M] = e.useState(null), [te, N] = e.useState(""), P = e.useRef(null), F = e.useRef(null), ne = e.useRef(null), re = e.useRef(null), ie = e.useRef({}), ae = e.useRef(null), I = n === "zh-CN", L = I ? {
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
			e.key === "Escape" && x(!1);
		};
		return window.addEventListener("keydown", e), () => window.removeEventListener("keydown", e);
	}, [_]), e.useEffect(() => () => {
		F.current !== null && window.clearTimeout(F.current);
	}, []), e.useEffect(() => {
		if (!j) return;
		let e = window.setTimeout(() => ne.current?.select(), 0), t = (e) => {
			e.key === "Escape" && (M(null), N(""));
		};
		return window.addEventListener("keydown", t), () => {
			window.clearTimeout(e), window.removeEventListener("keydown", t);
		};
	}, [j]);
	let oe = (e) => {
		A(e), F.current !== null && window.clearTimeout(F.current), F.current = window.setTimeout(() => {
			F.current = null, A(null);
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
	let R = async (e) => {
		try {
			await g.remove(e), O((t) => t.filter((t) => t.id !== e));
		} catch {
			oe(L.saveFailed);
		}
	}, se = () => {
		if (!t) return null;
		let e = y(t);
		if (!e.length) return null;
		let n = Kt(e), r;
		try {
			n = v(t, e, !0), r = t.buildFragment(null, n, d.copy, e)?.elements;
		} catch {}
		let i = r?.length ? r : e;
		if (!i?.length) return null;
		let a = {
			elements: Wt(i),
			width: n.width,
			height: n.height
		};
		return P.current = a, a;
	}, ce = () => {
		O(Zt()), l?.(), x(!0);
	}, le = (e, n) => {
		if (!t || !e.length) return;
		ee(t, C.drawing), i.updatePointerType(t, c.selection), p(t), u.setSelection(t, null);
		let r = a.getBoardContainer(t).getBoundingClientRect(), o = b(t) ?? [0, 0], l = t.viewport.zoom || 1, f = [o[0] + r.width / 2 / l, o[1] + r.height / 2 / l], h = n ? {
			x: 0,
			y: 0,
			width: n.width,
			height: n.height
		} : Kt(e), g = [f[0] - (h.x + h.width / 2), f[1] - (h.y + h.height / 2)];
		s.withNewBatch(t, () => {
			t.insertFragment({ elements: Wt(e) }, g, d.paste), m(t), p(t), u.setSelection(t, null);
		}), x(!1);
	}, ue = () => {
		let e = se() ?? P.current;
		if (!e) return oe(L.selectionMissing), !1;
		let t = D.length;
		return N(I ? `自定义素材 ${t + 1}` : `Custom material ${t + 1}`), M(e), !0;
	}, de = async () => {
		if (j) try {
			let e = te.trim() || (I ? `自定义素材 ${D.length + 1}` : `Custom material ${D.length + 1}`), t = await g.save({
				name: e,
				elements: Wt(j.elements),
				...j.width === void 0 ? {} : { width: j.width },
				...j.height === void 0 ? {} : { height: j.height }
			});
			O((e) => [t, ...e.filter((e) => e.id !== t.id)]), w("custom"), l?.(), x(!0), M(null), N(""), oe(L.saved);
		} catch {
			oe(L.saveFailed);
		}
	};
	e.useImperativeHandle(h, () => ({
		addSelectionToLibrary: ue,
		captureSelection: () => !!se()
	}));
	let fe = (e, t, n, r, i, a) => /* @__PURE__ */ V("article", {
		className: "lakex-material-card",
		children: [
			/* @__PURE__ */ V("button", {
				type: "button",
				className: "lakex-material-card__insert",
				title: `${L.insert}: ${t}`,
				onClick: () => le(n, i),
				children: [/* @__PURE__ */ B("span", {
					className: "lakex-material-card__canvas",
					children: /* @__PURE__ */ B(Jt, { elements: n })
				}), /* @__PURE__ */ B("span", {
					className: "lakex-material-card__footer",
					children: /* @__PURE__ */ B("span", { children: t })
				})]
			}),
			a && /* @__PURE__ */ V("div", {
				className: "lakex-material-card__details",
				children: [
					/* @__PURE__ */ B("strong", { children: t }),
					/* @__PURE__ */ B("p", { children: a.description }),
					/* @__PURE__ */ B("button", {
						type: "button",
						className: "lakex-material-card__use",
						"aria-label": `${L.use}: ${t}`,
						onPointerDown: (e) => e.stopPropagation(),
						onClick: (e) => {
							e.preventDefault(), e.stopPropagation(), le(n, i);
						},
						children: L.use
					})
				]
			}),
			r && /* @__PURE__ */ B("button", {
				type: "button",
				className: "lakex-material-card__remove",
				"aria-label": `${L.remove}: ${t}`,
				title: L.remove,
				onPointerDown: (e) => {
					e.preventDefault(), e.stopPropagation();
				},
				onClick: (e) => {
					e.preventDefault(), e.stopPropagation(), r();
				},
				children: "×"
			})
		]
	}, e), pe = o ? H(/* @__PURE__ */ B("div", {
		className: "lakex-material-trigger-wrap",
		"data-tooltip": L.library,
		children: /* @__PURE__ */ B("button", {
			type: "button",
			className: "lakex-material-trigger",
			title: L.library,
			"aria-label": L.library,
			"aria-expanded": _,
			onPointerDown: (e) => e.stopPropagation(),
			onClick: ce,
			children: /* @__PURE__ */ B(Yt, {})
		})
	}), o) : null;
	return /* @__PURE__ */ V(z, { children: [
		pe,
		k && typeof document < "u" && H(/* @__PURE__ */ V("div", {
			className: "lakex-material-toast",
			"data-theme": r ? "dark" : "light",
			role: "status",
			children: [/* @__PURE__ */ B("span", { children: "✓" }), k]
		}), document.body),
		j && typeof document < "u" && H(/* @__PURE__ */ B("div", {
			className: "lakex-material-name-dialog__backdrop",
			"data-theme": r ? "dark" : "light",
			onPointerDown: (e) => {
				e.target === e.currentTarget && (M(null), N(""));
			},
			children: /* @__PURE__ */ V("form", {
				className: "lakex-material-name-dialog",
				role: "dialog",
				"aria-modal": "true",
				"aria-labelledby": "lakex-material-name-dialog-title",
				onSubmit: (e) => {
					e.preventDefault(), de();
				},
				children: [
					/* @__PURE__ */ B("strong", {
						id: "lakex-material-name-dialog-title",
						children: L.nameDialogTitle
					}),
					/* @__PURE__ */ B("span", { children: L.nameDialogHint }),
					/* @__PURE__ */ B("input", {
						ref: ne,
						value: te,
						placeholder: L.namePlaceholder,
						onChange: (e) => N(e.target.value)
					}),
					/* @__PURE__ */ V("div", {
						className: "lakex-material-name-dialog__actions",
						children: [/* @__PURE__ */ B("button", {
							type: "button",
							onClick: () => {
								M(null), N("");
							},
							children: L.cancel
						}), /* @__PURE__ */ B("button", {
							type: "submit",
							children: L.confirm
						})]
					})
				]
			})
		}), document.body),
		_ && /* @__PURE__ */ B("div", {
			className: "lakex-material-library__backdrop",
			onPointerDown: (e) => {
				e.stopPropagation(), e.target === e.currentTarget && x(!1);
			},
			children: /* @__PURE__ */ V("section", {
				className: "lakex-material-library",
				role: "dialog",
				"aria-modal": "true",
				"aria-label": L.library,
				onPointerDown: (e) => e.stopPropagation(),
				children: [/* @__PURE__ */ V("header", {
					className: "lakex-material-library__header",
					children: [/* @__PURE__ */ B("div", {
						className: "lakex-material-library__main-tabs",
						role: "tablist",
						children: ["recommended", "custom"].map((e) => /* @__PURE__ */ B("button", {
							type: "button",
							role: "tab",
							"aria-selected": S === e,
							onClick: () => w(e),
							children: e === "recommended" ? L.recommended : L.custom
						}, e))
					}), /* @__PURE__ */ B("button", {
						type: "button",
						className: "lakex-material-library__close",
						"aria-label": L.close,
						title: L.close,
						onClick: () => x(!1),
						children: /* @__PURE__ */ B(Xt, {})
					})]
				}), S === "recommended" ? /* @__PURE__ */ V("div", {
					className: "lakex-material-library__recommended",
					children: [/* @__PURE__ */ B("nav", {
						className: "lakex-material-library__categories",
						"aria-label": L.recommended,
						children: Ut.map((e) => /* @__PURE__ */ V("button", {
							type: "button",
							role: "tab",
							"aria-selected": e.key === T,
							"aria-pressed": e.key === T,
							onClick: () => {
								let t = re.current, n = ie.current[e.key];
								t && n && (ae.current = e.key, E(e.key), t.scrollTo({
									top: n.offsetTop,
									behavior: "smooth"
								}), window.setTimeout(() => {
									ae.current = null;
								}, 400));
							},
							children: [e.icon && /* @__PURE__ */ B("span", { children: e.icon }), I ? e.zh : e.en]
						}, e.key))
					}), /* @__PURE__ */ B("div", {
						ref: re,
						className: "lakex-material-library__recommended-scroll",
						onScroll: (e) => {
							if (ae.current) return;
							let t = e.currentTarget;
							if (t.scrollTop + t.clientHeight >= t.scrollHeight - 2) {
								E(Ut[Ut.length - 1].key);
								return;
							}
							let n = t.scrollTop + Math.min(t.clientHeight * .28, 128), r = Ut[0].key;
							for (let e of Ut) {
								let t = ie.current[e.key];
								t && t.offsetTop <= n && (r = e.key);
							}
							E(r);
						},
						children: Ut.map((e) => /* @__PURE__ */ B("section", {
							ref: (t) => {
								ie.current[e.key] = t;
							},
							className: "lakex-material-library__recommended-section",
							"aria-label": I ? e.zh : e.en,
							children: /* @__PURE__ */ B("div", {
								className: "lakex-material-library__grid",
								children: Vt.filter((t) => t.categories.includes(e.key)).map((e) => {
									let t = e.build(n);
									return fe(e.id, I ? e.zh : e.en, t, void 0, void 0, e.sourceId ? { description: I ? e.descriptionZh || "" : e.descriptionEn || "" } : void 0);
								})
							})
						}, e.key))
					})]
				}) : /* @__PURE__ */ V("div", {
					className: "lakex-material-library__custom",
					children: [g.openFolder && /* @__PURE__ */ V("div", {
						className: "lakex-material-library__folder-row",
						children: [/* @__PURE__ */ B("button", {
							type: "button",
							className: "lakex-material-library__folder-open",
							onClick: () => g.openFolder?.(),
							children: L.openFolder
						}), /* @__PURE__ */ B("span", {
							className: "lakex-material-library__folder-hint",
							children: L.folderHint
						})]
					}), D.length ? /* @__PURE__ */ B("div", {
						className: "lakex-material-library__grid",
						children: D.map((e) => fe(e.id, e.name, e.elements, () => void R(e.id), e.width && e.height ? {
							width: e.width,
							height: e.height
						} : void 0))
					}) : /* @__PURE__ */ V("div", {
						className: "lakex-material-library__empty",
						children: [/* @__PURE__ */ V("div", {
							className: "lakex-material-library__empty-copy",
							children: [
								/* @__PURE__ */ B("strong", { children: L.emptyTitle }),
								/* @__PURE__ */ B("span", { children: L.emptyStepOne }),
								/* @__PURE__ */ B("span", { children: L.emptyStepTwo })
							]
						}), /* @__PURE__ */ V("div", {
							className: "lakex-material-library__empty-illustration",
							"aria-hidden": "true",
							children: [/* @__PURE__ */ V("div", {
								className: "lakex-material-library__empty-selection",
								children: [
									/* @__PURE__ */ B("i", {}),
									/* @__PURE__ */ B("b", {}),
									/* @__PURE__ */ B("em", {})
								]
							}), /* @__PURE__ */ V("div", {
								className: "lakex-material-library__empty-menu",
								children: [
									/* @__PURE__ */ B("i", {}),
									/* @__PURE__ */ B("i", {}),
									/* @__PURE__ */ B("b", { children: I ? "添加到素材库" : "Add to library" }),
									/* @__PURE__ */ B("i", {})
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
function tn({ board: t, locale: n, dark: r, hasContextSelection: i, position: a, onClose: o, onAddText: s, onAddShape: c, onAddLine: l, onAddToMaterialLibrary: u }) {
	let d = e.useRef(null), f = n === "zh-CN", p = t ? y(t) : [], [m, g] = e.useState([]);
	e.useEffect(() => {
		a && g(t ? y(t) : []);
	}, [a, t]);
	let _ = p.length ? p : m, v = _.length > 0 || i, b = f ? {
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
	let x = Math.max(8, Math.min(a.x, window.innerWidth - 208)), S = Math.max(8, Math.min(a.y, window.innerHeight - 300)), C = (e) => {
		e(), o();
	};
	return H(/* @__PURE__ */ V("div", {
		ref: d,
		className: "lakex-board-context-menu",
		role: "menu",
		"aria-label": f ? "画板菜单" : "Board menu",
		"data-theme": r ? "dark" : "light",
		style: {
			left: x,
			top: S
		},
		onContextMenu: (e) => {
			e.preventDefault(), e.stopPropagation();
		},
		children: [
			/* @__PURE__ */ V("button", {
				type: "button",
				role: "menuitem",
				onClick: () => C(s),
				children: [/* @__PURE__ */ B("span", { children: b.addText }), /* @__PURE__ */ B("kbd", { children: "T" })]
			}),
			/* @__PURE__ */ V("button", {
				type: "button",
				role: "menuitem",
				onClick: () => C(c),
				children: [/* @__PURE__ */ B("span", { children: b.addShape }), /* @__PURE__ */ B("kbd", { children: "S" })]
			}),
			/* @__PURE__ */ V("button", {
				type: "button",
				role: "menuitem",
				onClick: () => C(l),
				children: [/* @__PURE__ */ B("span", { children: b.addLine }), /* @__PURE__ */ B("kbd", { children: "⌘+L" })]
			}),
			/* @__PURE__ */ B("div", { className: "lakex-board-context-menu__divider" }),
			/* @__PURE__ */ V("button", {
				type: "button",
				role: "menuitem",
				disabled: !v,
				onClick: () => C(() => h(t, _)),
				children: [/* @__PURE__ */ B("span", { children: b.duplicate }), /* @__PURE__ */ B("kbd", { children: "⌘+D" })]
			}),
			/* @__PURE__ */ B("button", {
				type: "button",
				role: "menuitem",
				disabled: !v,
				onClick: () => C(() => u()),
				children: /* @__PURE__ */ B("span", { children: b.addMaterial })
			}),
			/* @__PURE__ */ V("button", {
				type: "button",
				role: "menuitem",
				"data-context-action": "delete",
				disabled: !v,
				onClick: () => C(() => t.deleteFragment(_)),
				children: [/* @__PURE__ */ B("span", { children: b.delete }), /* @__PURE__ */ B("kbd", { children: "⌫" })]
			})
		]
	}), document.body);
}
// docs/lakex-drawing-board-json-format-skills.md?raw
var nn = "# Lakex AI 画板 JSON 格式规范\n\n本文档用于指导 AI 把自然语言描述转换为 Lakex 画板可导入的 JSON。普通图表使用稳定、受控的 AI 中间格式；原生思维导图允许使用受校验的 `plaitValue` 树结构。应用会校验响应，再转换或挂载为原生画板元素。\n\n<!-- AI_RUNTIME_SPEC_START -->\n\n## AI 运行时精简规范\n\n只输出一个合法 JSON 对象，不要 Markdown、代码围栏、解释或注释。\n\n普通画板、流程图、UML、Smart 和 ER 根结构：\n\n`{\"version\":1,\"diagramType\":\"flowchart\",\"title\":\"可选标题\",\"nodes\":[],\"edges\":[]}`\n\n节点结构：\n\n`{\"id\":\"唯一ID\",\"shape\":\"图形\",\"x\":80,\"y\":80,\"width\":180,\"height\":64,\"text\":\"文字\",\"style\":{\"fill\":\"#E8F1FF\",\"strokeColor\":\"#5B8FF9\",\"strokeWidth\":1.5,\"strokeStyle\":\"solid\",\"fontSize\":14,\"textColor\":\"#273142\"}}`\n\n连线结构：\n\n`{\"id\":\"唯一ID\",\"source\":\"节点ID\",\"target\":\"节点ID\",\"sourceAnchor\":\"bottom\",\"targetAnchor\":\"top\",\"label\":\"可选文字\",\"style\":{\"lineType\":\"elbow\",\"strokeColor\":\"#697586\",\"strokeWidth\":1.5,\"strokeStyle\":\"solid\",\"endMarker\":\"arrow\"}}`\n\n允许的 `shape`：\n\n`rectangle,roundRectangle,ellipse,diamond,triangle,parallelogram,trapezoid,pentagon,hexagon,octagon,cloud,text,process,terminal,decision,data,connector,manualInput,preparation,predefinedProcess,document,multiDocument,database,internalStorage,delay,display,offPage,noteSquare,actor,useCase,component,container,note,package,simpleClass,class,interface,object,componentBox,activityClass,branchMerge,port,combinedFragment,template,activation,deletion`\n\n约束：\n\n- `version` 必须是数字 `1`，不能是字符串。\n- `diagramType` 必须根据用户意图填写为 `board,flowchart,uml,smart,er` 之一，并严格使用第 8 节对应分类的图形和布局规则。\n- ID 只能包含字母、数字、下划线、短横线；全部唯一。\n- 最多 80 个节点、120 条连线。\n- 节点必须使用 `shape` 和 `text` 字段，不能改成 `type`、`label`。\n- 坐标范围 `-5000..5000`；宽 `40..1200`；高 `24..800`。\n- 颜色只能是 `#RRGGBB`，填充可为 `transparent`。\n- 锚点只能是 `top,right,bottom,left`。\n- 线型只能是 `straight,elbow,curve`，箭头只能是 `arrow,none`。\n- 描边样式 `strokeStyle` 只能是 `solid,dashed,dotted`，默认 `solid`。\n- 每条连线必须引用已存在且不同的 source/target 节点。\n- 图形不能重叠；同层节点对齐，间距至少 32；流程图优先从上到下。\n- 连线不得穿过任何非起止节点，平行线段至少间隔 24px；分支节点周围预留至少 48px 连线通道。\n- `decision` 的“是/否”出口必须使用不同 `sourceAnchor`：纵向主流程通常“是”使用 `bottom`，“否”使用 `left` 或 `right`，并把否分支节点放在对应侧；禁止两条分支共用同一出口后重叠。\n- 锚点必须朝向另一个节点：上方来源进入目标用 `targetAnchor:top`，下方来源用 `bottom`，左侧来源用 `left`，右侧来源用 `right`。如果来源中心的 x 落在目标宽度内，禁止从目标 `left/right` 进入；如果来源中心的 y 落在目标高度内，禁止从目标 `top/bottom` 进入。\n- 多条连线进入同一节点且来源方向不同时，必须使用不同 `targetAnchor`；例如上方来源进入 `top`、左侧来源进入 `left`，不能为了对齐而让连线横穿目标图形。\n- 普通节点推荐 180×64，判断节点推荐 180×110。\n- 只要用户要求思维导图、脑图或 mind map，禁止使用 `nodes + edges`，必须返回原生 `plaitValue` 树结构。\n\n思维导图强制根结构：\n\n`{\"plaitValue\":[{\"id\":\"mind_root\",\"type\":\"mind\",\"data\":{\"topic\":{\"children\":[{\"text\":\"中心主题\"}],\"type\":\"paragraph\"}},\"children\":[],\"layout\":\"right\",\"points\":[[0,0]]}]}`\n\n思维导图约束：\n\n- 顶层只能放 `type:\"mind\"` 根节点；所有后代必须是 `type:\"mind_child\"`。\n- 父子关系只通过嵌套 `children` 表达，叶子必须使用 `children:[]`；禁止输出独立 `edges`。\n- 每个节点都必须有唯一 `id` 和 `data.topic`；`topic` 必须是 `{\"children\":[{\"text\":\"文字\"}],\"type\":\"paragraph\"}`。\n- 根节点必须包含 `layout` 和单点 `points`；默认使用 `layout:\"right\"`、`points:[[0,0]]`。后代节点不要输出 `points`。\n- 思维导图响应不要同时输出 `version`、`nodes`、`edges`、`shape`、`x`、`y`、`width` 或 `height`。\n\n<!-- AI_RUNTIME_SPEC_END -->\n\n## 1. 输出要求\n\n1. 只输出一个合法 JSON 对象，不要输出 Markdown 代码块、解释、注释或前后缀。\n2. 普通图表根对象必须包含 `version`、`diagramType`、`nodes`、`edges`；原生思维导图必须改用第 7 节的 `plaitValue`。\n3. 普通图表的 `version` 固定为 `1`。\n4. 所有 `id` 在同一份 JSON 内唯一，只能包含字母、数字、下划线和短横线。\n5. 最多 80 个节点、120 条连线。不要生成孤立且没有信息的装饰元素。\n6. 坐标单位为画板逻辑像素。建议把图形放在 `x=80..1400`、`y=80..900` 范围内。\n7. 图形之间至少保留 32px 间距，避免重叠；同层节点对齐，布局方向保持一致。\n8. 节点文本应简洁。中文通常不超过 20 个字，英文通常不超过 60 个字符。\n9. 不允许输出 HTML、脚本、图片 URL、data URL、事件、函数或 Drawnix/Plait 私有字段。\n\n## 2. 普通图表根对象\n\n```json\n{\n  \"version\": 1,\n  \"diagramType\": \"flowchart\",\n  \"title\": \"可选的图表标题\",\n  \"nodes\": [],\n  \"edges\": []\n}\n```\n\n| 字段      | 类型   | 必填 | 说明                               |\n| --------- | ------ | ---- | ---------------------------------- |\n| `version` | number | 是   | 固定为 `1`                         |\n| `diagramType` | string | 是 | `board,flowchart,uml,smart,er` 之一 |\n| `title`   | string | 否   | 图表标题，应用不会把它自动插入画布 |\n| `nodes`   | array  | 是   | 节点列表                           |\n| `edges`   | array  | 是   | 连线列表                           |\n\n## 3. 节点\n\n```json\n{\n  \"id\": \"node_start\",\n  \"shape\": \"terminal\",\n  \"x\": 120,\n  \"y\": 120,\n  \"width\": 160,\n  \"height\": 64,\n  \"text\": \"开始\",\n  \"style\": {\n    \"fill\": \"#E8F1FF\",\n    \"strokeColor\": \"#5B8FF9\",\n    \"strokeWidth\": 1.5,\n    \"strokeStyle\": \"solid\",\n    \"fontSize\": 14,\n    \"textColor\": \"#273142\"\n  }\n}\n```\n\n### 3.1 节点字段\n\n| 字段     | 类型   | 必填 | 约束                         |\n| -------- | ------ | ---- | ---------------------------- |\n| `id`     | string | 是   | 唯一，1–64 字符              |\n| `shape`  | string | 是   | 必须来自第 3.2 节            |\n| `x`      | number | 是   | 左上角 X，范围 `-5000..5000` |\n| `y`      | number | 是   | 左上角 Y，范围 `-5000..5000` |\n| `width`  | number | 是   | 范围 `40..1200`              |\n| `height` | number | 是   | 范围 `24..800`               |\n| `text`   | string | 否   | 最多 500 字符                |\n| `style`  | object | 否   | 只允许第 3.3 节字段          |\n\n### 3.2 支持的图形\n\n基础图形：\n\n- `rectangle`：矩形\n- `roundRectangle`：圆角矩形\n- `ellipse`：椭圆\n- `diamond`：菱形\n- `triangle`：三角形\n- `parallelogram`：平行四边形\n- `trapezoid`：梯形\n- `pentagon`：五边形\n- `hexagon`：六边形\n- `octagon`：八边形\n- `cloud`：云形\n- `text`：无边框文本\n\n流程图：\n\n- `process`：处理步骤\n- `terminal`：开始或结束\n- `decision`：条件判断\n- `data`：数据输入或输出\n- `connector`：页内连接\n- `manualInput`：手动输入\n- `preparation`：准备\n- `predefinedProcess`：子流程\n- `document`：文档\n- `multiDocument`：多文档\n- `database`：数据库\n- `internalStorage`：内部存储\n- `delay`：延迟\n- `display`：显示\n- `offPage`：页外连接\n- `noteSquare`：注释\n\nSmart：\n\n- `actor`：角色\n- `useCase`：用例\n- `component`：组件\n- `container`：容器\n- `note`：便签\n- `package`：包\n\nUML：\n\n- `actor`：角色\n- `useCase`：用例\n- `component`：组件\n- `container`：容器\n- `note`：便签\n- `package`：包\n- `simpleClass`：简单类\n- `class`：类\n- `interface`：接口\n- `object`：对象\n- `componentBox`：组件框\n- `activityClass`：活动\n- `branchMerge`：分支或合并\n- `port`：端口\n- `combinedFragment`：组合片段\n- `template`：模板\n- `activation`：激活生命线\n- `deletion`：销毁节点\n\nER：\n\n- `rectangle`：实体\n- `roundRectangle`：弱实体\n- `diamond`：关系\n- `ellipse`：属性\n- `parallelogram`：关联实体\n- `class`：带字段明细的实体\n\n### 3.3 节点样式\n\n| 字段          | 类型   | 约束                              |\n| ------------- | ------ | --------------------------------- |\n| `fill`        | string | `#RRGGBB`；透明使用 `transparent` |\n| `strokeColor` | string | `#RRGGBB`                         |\n| `strokeWidth` | number | `0..8`                            |\n| `strokeStyle` | string | `solid`、`dashed`、`dotted`       |\n| `fontSize`    | number | `10..72`                          |\n| `textColor`   | string | `#RRGGBB`                         |\n\n推荐色板：\n\n- 蓝：填充 `#E8F1FF`，描边 `#5B8FF9`\n- 绿：填充 `#EAF8F0`，描边 `#5BB98C`\n- 黄：填充 `#FFF6D9`，描边 `#D9A441`\n- 橙：填充 `#FFF0E6`，描边 `#E58B50`\n- 紫：填充 `#F3EBFF`，描边 `#9B71D1`\n- 灰：填充 `#F3F4F6`，描边 `#8B95A5`\n- 默认正文色：`#273142`\n\n颜色应表达语义并保持一致。普通流程建议使用同一主色，仅给判断、异常或关键节点使用强调色。\n\n## 4. 连线\n\n```json\n{\n  \"id\": \"edge_start_to_check\",\n  \"source\": \"node_start\",\n  \"target\": \"node_check\",\n  \"sourceAnchor\": \"bottom\",\n  \"targetAnchor\": \"top\",\n  \"label\": \"\",\n  \"style\": {\n    \"lineType\": \"elbow\",\n    \"strokeColor\": \"#697586\",\n    \"strokeWidth\": 1.5,\n    \"strokeStyle\": \"solid\",\n    \"endMarker\": \"arrow\"\n  }\n}\n```\n\n### 4.1 连线字段\n\n| 字段           | 类型   | 必填 | 约束                                        |\n| -------------- | ------ | ---- | ------------------------------------------- |\n| `id`           | string | 是   | 唯一，1–64 字符                             |\n| `source`       | string | 是   | 必须引用存在的节点 ID                       |\n| `target`       | string | 是   | 必须引用存在的节点 ID，不能与 `source` 相同 |\n| `sourceAnchor` | string | 否   | `top`、`right`、`bottom`、`left`，默认自动  |\n| `targetAnchor` | string | 否   | `top`、`right`、`bottom`、`left`，默认自动  |\n| `label`        | string | 否   | 最多 120 字符，例如“是”“否”                 |\n| `style`        | object | 否   | 见第 4.2 节                                 |\n\n### 4.2 连线样式\n\n| 字段          | 类型   | 约束                         |\n| ------------- | ------ | ---------------------------- |\n| `lineType`    | string | `straight`、`elbow`、`curve` |\n| `strokeColor` | string | `#RRGGBB`                    |\n| `strokeWidth` | number | `0.5..8`                     |\n| `strokeStyle` | string | `solid`、`dashed`、`dotted`  |\n| `endMarker`   | string | `arrow` 或 `none`            |\n\n默认使用 `elbow` 和 `arrow`。流程方向应通过锚点表达，例如纵向流程使用 `bottom -> top`，横向流程使用 `right -> left`。\n\n### 4.3 防止连线与箭头重叠\n\n- 连线只能在起点和终点处接触节点边界，任何中间线段都不能穿过其他节点。\n- 同一节点有多条出边时，优先分配不同的 `sourceAnchor`；同一节点有多条入边时，优先分配不同的 `targetAnchor`。\n- 纵向流程的普通步骤使用 `bottom -> top`。判断节点的主分支继续向下，使用 `bottom -> top`；另一分支向左或向右展开，使用 `left -> right` 或 `right -> left`。\n- 判断条件的两个出口不得同时使用 `bottom`，否则箭头和“是/否”标签会重叠。默认约定：“是”沿主流程向下，“否”向距离其他节点更远的一侧展开。\n- 分支目标节点必须位于出口方向：从 `left` 离开的目标放在判断节点左侧，从 `right` 离开的目标放在右侧，从 `bottom` 离开的目标放在下方。\n- `targetAnchor` 必须位于面向来源节点的一侧：来源在上方时连接 `top`，来源在下方时连接 `bottom`，来源在左侧时连接 `left`，来源在右侧时连接 `right`。不得选择需要让最后一段连线穿过目标内部才能到达的锚点。\n- 特别注意“斜上方来源”：若来源中心的 x 仍落在目标的 `[x, x + width]` 范围内，应视为上方来源并连接 `top`，不能连接 `left/right`；“斜侧方来源”按相同原则检查 y 投影。\n- 同一目标有多条入边时，根据各来源位置分配不同入口。例如失败节点同时接收上方注册流程和左侧校验流程时，应分别使用 `top` 和 `left`，不能共用入口或让其中一条线穿过失败节点。\n- 两条平行连线的可见线段至少间隔 24px；连线与非起止节点边缘至少间隔 24px；判断节点与分支目标之间建议保留 80px 以上通道。\n- 回流线放在流程外侧，不能逆向穿过主流程节点。回流目标应使用侧边锚点，例如 `top -> left`，不要与主流程的 `bottom -> top` 共用路径。\n- “是”“否”等标签必须属于不同连线并跟随各自出口；标签附近至少保留 16px 空白，不要放在两条线的交叉点或重合线段上。\n\n纵向判断分支推荐结构：\n\n```json\n[\n  {\n    \"id\": \"edge_yes\",\n    \"source\": \"decision_stock\",\n    \"target\": \"deduct_stock\",\n    \"sourceAnchor\": \"bottom\",\n    \"targetAnchor\": \"top\",\n    \"label\": \"是\",\n    \"style\": { \"lineType\": \"elbow\", \"endMarker\": \"arrow\" }\n  },\n  {\n    \"id\": \"edge_no\",\n    \"source\": \"decision_stock\",\n    \"target\": \"sold_out\",\n    \"sourceAnchor\": \"right\",\n    \"targetAnchor\": \"left\",\n    \"label\": \"否\",\n    \"style\": { \"lineType\": \"elbow\", \"endMarker\": \"arrow\" }\n  }\n]\n```\n\n其中 `deduct_stock` 必须位于 `decision_stock` 下方，`sold_out` 必须位于其右侧。若右侧已有节点，则整体镜像到左侧，并改用 `left -> right`。\n\n## 5. 布局规则\n\n- 先确定主方向：流程图优先从上到下，架构图优先从左到右。\n- 同一层级使用相同的 `width`、`height` 和对齐线。\n- 一般节点建议 `width=160..220`、`height=56..88`。\n- 判断节点建议 `width=150..190`、`height=90..120`。\n- UML 类图建议 `width=200..280`、`height=120..220`。\n- 横向节点中心间距建议 240px，纵向节点中心间距建议 140px。\n- 分支汇聚前后留出额外空间，判断分支建议横向中心间距至少 280px，避免连线穿过节点。\n- 先放置节点，再按节点位置分配锚点；若连线会穿过节点，应移动分支节点或切换到另一侧，而不是继续输出重叠连线。\n- 连线只连接语义相关节点，不要用连线绘制装饰边框。\n\n### 5.1 思维导图\n\n思维导图不使用本节的坐标和连线布局规则，也不允许使用普通 `nodes + edges` 图形模拟。必须直接使用第 7 节的原生 `plaitValue` 树结构，由 Plait Mind 组件根据 `children` 和 `layout` 自动计算节点位置与分支连线。\n\n## 6. 普通流程图中间格式示例\n\n用户描述：“生成一个用户提交工单的流程图，审核通过后进入处理中，不通过则退回修改，最后完成。”\n\n模型在使用 `nodes + edges` 模式时应只返回以下 JSON；这段示例是流程图示例，其他类型必须改用第 8 节对应规范，不适用于原生思维导图 `plaitValue` 模式：\n\n```json\n{\n  \"version\": 1,\n  \"diagramType\": \"flowchart\",\n  \"title\": \"工单处理流程\",\n  \"nodes\": [\n    {\n      \"id\": \"start\",\n      \"shape\": \"terminal\",\n      \"x\": 360,\n      \"y\": 80,\n      \"width\": 160,\n      \"height\": 56,\n      \"text\": \"开始\",\n      \"style\": {\n        \"fill\": \"#EAF8F0\",\n        \"strokeColor\": \"#5BB98C\",\n        \"fontSize\": 14,\n        \"textColor\": \"#273142\"\n      }\n    },\n    {\n      \"id\": \"submit\",\n      \"shape\": \"process\",\n      \"x\": 350,\n      \"y\": 190,\n      \"width\": 180,\n      \"height\": 64,\n      \"text\": \"提交工单\"\n    },\n    {\n      \"id\": \"review\",\n      \"shape\": \"decision\",\n      \"x\": 350,\n      \"y\": 310,\n      \"width\": 180,\n      \"height\": 110,\n      \"text\": \"审核通过？\",\n      \"style\": {\n        \"fill\": \"#FFF6D9\",\n        \"strokeColor\": \"#D9A441\"\n      }\n    },\n    {\n      \"id\": \"revise\",\n      \"shape\": \"process\",\n      \"x\": 80,\n      \"y\": 330,\n      \"width\": 180,\n      \"height\": 64,\n      \"text\": \"退回修改\"\n    },\n    {\n      \"id\": \"processing\",\n      \"shape\": \"process\",\n      \"x\": 350,\n      \"y\": 500,\n      \"width\": 180,\n      \"height\": 64,\n      \"text\": \"处理中\"\n    },\n    {\n      \"id\": \"done\",\n      \"shape\": \"terminal\",\n      \"x\": 360,\n      \"y\": 630,\n      \"width\": 160,\n      \"height\": 56,\n      \"text\": \"完成\",\n      \"style\": {\n        \"fill\": \"#EAF8F0\",\n        \"strokeColor\": \"#5BB98C\"\n      }\n    }\n  ],\n  \"edges\": [\n    {\n      \"id\": \"e1\",\n      \"source\": \"start\",\n      \"target\": \"submit\",\n      \"sourceAnchor\": \"bottom\",\n      \"targetAnchor\": \"top\"\n    },\n    {\n      \"id\": \"e2\",\n      \"source\": \"submit\",\n      \"target\": \"review\",\n      \"sourceAnchor\": \"bottom\",\n      \"targetAnchor\": \"top\"\n    },\n    {\n      \"id\": \"e3\",\n      \"source\": \"review\",\n      \"target\": \"processing\",\n      \"sourceAnchor\": \"bottom\",\n      \"targetAnchor\": \"top\",\n      \"label\": \"是\"\n    },\n    {\n      \"id\": \"e4\",\n      \"source\": \"review\",\n      \"target\": \"revise\",\n      \"sourceAnchor\": \"left\",\n      \"targetAnchor\": \"right\",\n      \"label\": \"否\"\n    },\n    {\n      \"id\": \"e5\",\n      \"source\": \"revise\",\n      \"target\": \"submit\",\n      \"sourceAnchor\": \"top\",\n      \"targetAnchor\": \"left\"\n    },\n    {\n      \"id\": \"e6\",\n      \"source\": \"processing\",\n      \"target\": \"done\",\n      \"sourceAnchor\": \"bottom\",\n      \"targetAnchor\": \"top\"\n    }\n  ]\n}\n```\n\n注意：实际响应不能包含上面的 Markdown 代码围栏，只包含 JSON 对象。若生成原生思维导图，则应改用第 7 节的 `{ \"plaitValue\": [...] }` 根结构。\n\n<!-- AI_NATIVE_MIND_SPEC_START -->\n\n## 7. AI 原生思维导图 `plaitValue` 规范\n\n`plaitValue` 是思维导图组件和画板卡片使用的原生 Plait 元素数组。普通图表继续使用 `version + nodes + edges`，但 AI 生成思维导图时必须直接返回 `{ \"plaitValue\": [...] }`。不要套用 `drawnix`、`elements` 或其他持久化包裹结构。\n\n### 7.1 原生思维导图结构\n\n思维导图不是由独立的 `edges` 元素组成，而是由一棵嵌套树组成：\n\n- 根节点的 `type` 是 `mind`；兼容旧数据时也可能看到 `mindmap`。\n- 子孙节点的 `type` 是 `mind_child`，关系由父节点的 `children` 表达。\n- 每个节点都必须有唯一 `id`、`data` 和 `children`；叶子节点使用空数组 `children: []`。\n- `data.topic` 是 Slate 段落，不是普通字符串，结构固定为 `{ \"children\": [{ \"text\": \"...\" }], \"type\": \"paragraph\" }`。\n- 根节点通常有 `layout` 和单点 `points`。`points` 是根节点左上角逻辑坐标，格式为 `[[x, y]]`，不是普通图形的 `[[left, top], [right, bottom]]`。\n- `layout` 支持 `right`、`left`、`standard`、`upward`、`downward`，以及 `right-bottom-indented`、`right-top-indented`、`left-top-indented`、`left-bottom-indented`。\n- `rightNodeCount` 用于 `standard` 布局区分根节点左右分支；没有左右分支时可以省略。不要把它写到子节点上。\n- `fill`、`strokeColor`、`strokeWidth`、`strokeStyle`、`shape`、`branchColor`、`branchWidth`、`branchShape`、`isCollapsed`、`manualWidth` 等是可选的原生样式或布局字段，应使用项目已有值，不要创造新的字段名。\n- `shape` 的原生思维导图值是 `round-rectangle` 或 `underline`；它与 AI 中间格式的 `roundRectangle` 不是同一个字段值。\n\n最小可用的原生思维导图示例：\n\n```json\n{\n  \"plaitValue\": [\n    {\n      \"id\": \"tnpPz\",\n      \"type\": \"mind\",\n      \"data\": {\n        \"topic\": {\n          \"children\": [{ \"text\": \"中心主题\" }],\n          \"type\": \"paragraph\"\n        }\n      },\n      \"children\": [\n        {\n          \"id\": \"ntyaw\",\n          \"type\": \"mind_child\",\n          \"data\": {\n            \"topic\": {\n              \"children\": [{ \"text\": \"1111\" }],\n              \"type\": \"paragraph\"\n            }\n          },\n          \"children\": []\n        },\n        {\n          \"id\": \"xNewH\",\n          \"type\": \"mind_child\",\n          \"data\": {\n            \"topic\": {\n              \"children\": [{ \"text\": \"22222\" }],\n              \"type\": \"paragraph\"\n            }\n          },\n          \"children\": []\n        }\n      ],\n      \"layout\": \"right\",\n      \"points\": [[0, 0]]\n    }\n  ]\n}\n```\n\n带二级分支时，只需继续嵌套 `children`，不要新增 `edges`：\n\n```json\n{\n  \"id\": \"ntyaw\",\n  \"type\": \"mind_child\",\n  \"data\": {\n    \"topic\": {\n      \"children\": [{ \"text\": \"用户系统\" }],\n      \"type\": \"paragraph\"\n    }\n  },\n  \"children\": [\n    {\n      \"id\": \"ntyaw-login\",\n      \"type\": \"mind_child\",\n      \"data\": {\n        \"topic\": {\n          \"children\": [{ \"text\": \"登录\" }],\n          \"type\": \"paragraph\"\n        }\n      },\n      \"children\": []\n    }\n  ]\n}\n```\n\n### 7.2 原生思维导图与 AI 格式的转换边界\n\n保存或恢复卡片时读取 `value.plaitValue`。调用 AI 时，普通图表使用 `nodes + edges`，需要通过 `convertAIBoardDocument` 转换；原生思维导图可以直接使用 `{ \"plaitValue\": [...] }`，应用只做安全校验、字段规范化和容器提取，然后通过原生 Mind 插入流程挂载。不要把 `mind_child` 拆成普通几何节点或独立 `edges`；必须保持父子嵌套结构，否则会出现 `mind element has not been mounted` 或无法计算节点边界的问题。\n\n两种响应格式的处理边界如下：\n\n| AI 响应根结构 | 适用场景 | 应用处理 |\n| --- | --- | --- |\n| `{ \"version\": 1, \"diagramType\": \"...\", \"nodes\": [], \"edges\": [] }` | 普通画板、流程图、UML、Smart、ER | 按 `diagramType` 校验图形集合，再转换为 geometry / arrow-line 元素 |\n| `{ \"plaitValue\": [{ \"type\": \"mind\", \"children\": [...] }] }` | 所有思维导图、脑图、mind map 请求 | 提取并校验原生树，直接挂载为 `mind` 元素 |\n\n因此，你给出的 `plaitValue` 不需要再转换成 `nodes + edges`；只需要保留完整的 `mind` / `mind_child` 树结构，并作为 AI 响应的根对象返回。\n\n<!-- AI_NATIVE_MIND_SPEC_END -->\n\n<!-- AI_DIAGRAM_TYPE_SPEC_START -->\n\n## 8. 流程图、UML、Smart 与 ER 分类规范\n\n除原生思维导图外，AI 必须先识别用户需要的图表类型，并在根对象中填写对应的 `diagramType`。除非用户明确要求混合图，否则禁止跨分类借用图形；存在对应语义图形时，不能用普通矩形代替。\n\n类型选择优先级：\n\n- 操作步骤、审批、业务流转、条件分支、异常回退：`flowchart`。\n- 用例图、类图、组件图、活动图、时序或系统建模：`uml`。\n- 角色协作、概念关系、系统模块、容器和便签式架构表达：`smart`。\n- 数据库表、实体、属性、主外键和实体关系：`er`。\n- 只是自由排版、信息卡片或无法归入以上类型：`board`。\n- 思维导图、脑图、mind map 不使用 `diagramType`，必须改用第 7 节的原生 `plaitValue`。\n\n### 8.1 流程图 `flowchart`\n\n只使用 `process,terminal,decision,data,connector,manualInput,preparation,predefinedProcess,document,multiDocument,database,internalStorage,delay,display,offPage,noteSquare,text`。\n\n- 开始和结束必须使用 `terminal`；普通操作使用 `process`；条件分支使用 `decision`，不能用普通 `diamond` 代替。\n- 输入输出使用 `data`，数据存储按语义使用 `database` 或 `internalStorage`，可复用流程使用 `predefinedProcess`。\n- 主流程优先自上而下。判断节点的不同出口必须使用不同锚点，并在连线 `label` 中明确“是/否”“成功/失败”等条件。\n- 流转线默认 `endMarker:\"arrow\"`；注释线才允许 `endMarker:\"none\"`。\n\n### 8.2 UML `uml`\n\n只使用 `actor,useCase,component,container,note,package,simpleClass,class,interface,object,componentBox,activityClass,branchMerge,port,combinedFragment,template,activation,deletion,text`。\n\n按 UML 子类型选择图形：\n\n- 用例图：参与者用 `actor`，用例用 `useCase`，系统边界用 `container`。\n- 类图：类用 `class` 或 `simpleClass`，接口用 `interface`，实例用 `object`，泛型定义用 `template`。`class/interface` 的 `text` 第一行是名称，后续行是属性或方法。\n- 组件图：组件用 `component` 或 `componentBox`，分组用 `package/container`，接口连接点用 `port`。\n- 活动图：活动使用 `activityClass`，判断或汇合使用 `branchMerge`。\n- 时序表达：参与对象使用 `actor/object`，生命期激活使用 `activation`，组合条件使用 `combinedFragment`，销毁点使用 `deletion`。\n\nUML 连线的 `label` 应写明关系语义，如“继承”“实现”“依赖”“关联”“包含”。继承、实现或有向依赖使用 `endMarker:\"arrow\"`；普通关联使用 `endMarker:\"none\"`。同一层的类或组件应对齐，并为关系文字预留空间。\n\n### 8.3 Smart `smart`\n\n只使用 `actor,useCase,component,container,note,package,text`。\n\n- 人员或外部参与方使用 `actor`，目标或能力使用 `useCase`，模块使用 `component`，边界或系统域使用 `container`。\n- 同一业务域用 `package` 分组，补充说明使用 `note`，不能把便签作为流程节点。\n- Smart 图用于高层概念、协作和架构关系，不应混入流程图的 `decision/process` 或 UML 类明细图形。\n- 布局优先从左到右：角色在左、能力或组件居中、容器或系统边界在右；关联线通常使用 `endMarker:\"none\"`，存在明确方向时才使用箭头。\n\n### 8.4 ER `er`\n\n只使用 `rectangle,roundRectangle,diamond,ellipse,parallelogram,class,text`。\n\n- 实体使用 `rectangle`；弱实体使用 `roundRectangle`；关系使用 `diamond`；属性使用 `ellipse`；关联实体使用 `parallelogram`。\n- 需要展示表字段时使用 `class`：第一行是实体名，后续每行一个字段，可用 `PK`、`FK` 标记主键和外键。\n- ER 关系线使用 `endMarker:\"none\"`。基数写入 `label`，使用 `1:1`、`1:N`、`M:N`、`0..1` 或 `0..N` 等明确标记。\n- 实体按主要关系横向或网格排布；关系菱形位于关联实体之间，属性靠近所属实体。禁止连线穿过其他实体或属性。\n- 关系节点必须同时连接至少两个实体；属性只能连接所属实体，不得形成独立业务流程。\n\n### 8.5 分类校验\n\n应用会根据 `diagramType` 校验每个节点的 `shape`。如果 UML、Smart、ER 或流程图使用了其他分类的图形，整份 AI 响应会被拒绝；因此必须先选类型，再生成节点和连线。\n\n<!-- AI_DIAGRAM_TYPE_SPEC_END -->\n", rn = "<!-- AI_RUNTIME_SPEC_START -->", an = "<!-- AI_RUNTIME_SPEC_END -->", on = "<!-- AI_NATIVE_MIND_SPEC_START -->", sn = "<!-- AI_NATIVE_MIND_SPEC_END -->", cn = "<!-- AI_DIAGRAM_TYPE_SPEC_START -->", ln = "<!-- AI_DIAGRAM_TYPE_SPEC_END -->", un = (e, t, n) => {
	let r = e.indexOf(t), i = e.indexOf(n);
	return r < 0 || i <= r ? e : e.slice(r + t.length, i).trim();
}, dn = un(nn, rn, an), fn = un(nn, on, sn), pn = [
	"你是 Lakex AI 画板数据生成器。",
	"请严格遵守下面的格式规范，根据用户描述生成一份可以直接导入画板的 JSON。",
	"最终响应只能包含 JSON 对象，不能包含 Markdown 代码围栏、解释或注释。",
	"",
	dn,
	"",
	"以下是流程图、UML、Smart 和 ER 必须分别使用的分类规范：",
	un(nn, cn, ln),
	"",
	"以下是思维导图必须直接使用的第 7 条原生规范：",
	fn
].join("\n"), mn = {
	rectangle: A.rectangle,
	roundRectangle: A.roundRectangle,
	ellipse: A.ellipse,
	diamond: A.diamond,
	triangle: A.triangle,
	parallelogram: A.parallelogram,
	trapezoid: A.trapezoid,
	pentagon: A.pentagon,
	hexagon: A.hexagon,
	octagon: A.octagon,
	cloud: A.cloud,
	text: A.text,
	process: M.process,
	terminal: M.terminal,
	decision: M.decision,
	data: M.data,
	connector: M.connector,
	manualInput: M.manualInput,
	preparation: M.preparation,
	predefinedProcess: M.predefinedProcess,
	document: M.document,
	multiDocument: M.multiDocument,
	database: M.database,
	internalStorage: M.internalStorage,
	delay: M.delay,
	display: M.display,
	offPage: M.offPage,
	noteSquare: M.noteSquare,
	actor: N.actor,
	useCase: N.useCase,
	component: N.component,
	container: N.container,
	note: N.note,
	package: N.package,
	simpleClass: N.simpleClass,
	class: N.class,
	interface: N.interface,
	object: N.object,
	componentBox: N.componentBox,
	activityClass: N.activityClass,
	branchMerge: N.branchMerge,
	port: N.port,
	combinedFragment: N.combinedFragment,
	template: N.template,
	activation: N.activation,
	deletion: N.deletion
}, hn = {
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
}, gn = new Map(Object.entries(mn).map(([e, t]) => [t, e])), Z = (e) => !!e && typeof e == "object" && !Array.isArray(e), _n = (e, t, n) => Math.min(n, Math.max(t, e)), Q = (e, t, n, r) => {
	let i = typeof e == "number" ? e : Number(e);
	return Number.isFinite(i) ? _n(i, n, r) : t;
}, $ = (e, t, n = "") => typeof e == "string" ? e.slice(0, t) : n, vn = (e, t, n = !1) => n && e === "transparent" ? "transparent" : typeof e == "string" && /^#[0-9a-f]{6}$/i.test(e) ? e.toUpperCase() : t, yn = (e) => e === "top" || e === "right" || e === "bottom" || e === "left" ? e : void 0, bn = (e) => e === "board" || e === "flowchart" || e === "uml" || e === "smart" || e === "er" ? e : void 0, xn = (e) => e === w.dashed || e === w.dotted ? e : w.solid, Sn = (e, t) => Math.max(0, Math.min(e.x + e.width, t.x + t.width) - Math.max(e.x, t.x)) * Math.max(0, Math.min(e.y + e.height, t.y + t.height) - Math.max(e.y, t.y)) / Math.min(e.width * e.height, t.width * t.height), Cn = (e, t) => {
	if (e.length < 2) return e;
	let n = 0;
	for (let t = 0; t < e.length; t += 1) for (let r = t + 1; r < e.length; r += 1) Sn(e[t], e[r]) >= .35 && (n += 1);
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
}, wn = (e) => {
	if (typeof e != "string") return e;
	let t = e.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
	try {
		return JSON.parse(t);
	} catch {
		throw Error("AI_RESPONSE_NOT_JSON");
	}
}, Tn = /* @__PURE__ */ new Set([
	"right",
	"left",
	"standard",
	"upward",
	"downward",
	"right-bottom-indented",
	"right-top-indented",
	"left-top-indented",
	"left-bottom-indented"
]), En = (e, t) => {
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
			}), typeof e.color == "string" && (r.color = vn(e.color, "#273142")), e["font-size"] !== void 0 && (r["font-size"] = String(Q(e["font-size"], 14, 10, 72))), r;
		})
	};
}, Dn = (e, t) => {
	if (!Array.isArray(e)) return [t];
	let n = e.filter((e) => Array.isArray(e) && e.length >= 2 && Number.isFinite(Number(e[0])) && Number.isFinite(Number(e[1]))).slice(0, 8).map((e) => [_n(Number(e[0]), -5e3, 5e3), _n(Number(e[1]), -5e3, 5e3)]);
	return n.length ? n : [t];
}, On = (e, t, n, r, i, a) => {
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
		data: { topic: En(e.data.topic, `${r}.data.topic`) },
		children: c.map((e, n) => On(e, t, !1, `${r}.children[${n}]`, i, a + 1))
	};
	return n ? (l.points = Dn(e.points, i), l.layout = Tn.has(String(e.layout)) ? e.layout : "right") : Tn.has(String(e.layout)) && (l.layout = e.layout), typeof e.rightNodeCount == "number" && (l.rightNodeCount = Math.max(0, Math.floor(e.rightNodeCount))), typeof e.manualWidth == "number" && (l.manualWidth = Q(e.manualWidth, 0, 40, 1200)), typeof e.isCollapsed == "boolean" && (l.isCollapsed = e.isCollapsed), (e.shape === "round-rectangle" || e.shape === "underline") && (l.shape = e.shape), (e.branchShape === "bight" || e.branchShape === "polyline") && (l.branchShape = e.branchShape), typeof e.fill == "string" && (l.fill = vn(e.fill, "#E8F1FF", !0)), typeof e.strokeColor == "string" && (l.strokeColor = vn(e.strokeColor, "#5B8FF9")), e.strokeWidth !== void 0 && (l.strokeWidth = Q(e.strokeWidth, 1.5, 0, 8)), e.strokeStyle !== void 0 && (l.strokeStyle = xn(e.strokeStyle)), typeof e.branchColor == "string" && (l.branchColor = vn(e.branchColor, "#5B8FF9")), e.branchWidth !== void 0 && (l.branchWidth = Q(e.branchWidth, 1.5, .5, 8)), l;
}, kn = (e) => {
	if (!Array.isArray(e) || e.length === 0 || e.length > 20) throw Error("AI_NATIVE_SIZE_INVALID");
	let t = /* @__PURE__ */ new Set(), n = 0;
	return e.map((e, r) => {
		let i = t.size, a = On(e, t, !0, `plaitValue[${r}]`, [120 + r * 360, 120], 0);
		if (n += t.size - i, n > 80) throw Error("AI_NATIVE_SIZE_INVALID");
		return a;
	});
};
function An(e) {
	let t = wn(e);
	if (Z(t)) {
		let e = Array.isArray(t.plaitValue) ? t.plaitValue : Array.isArray(t.elements) ? t.elements : null;
		if (e) return {
			kind: "native",
			elements: kn(e)
		};
	}
	return {
		kind: "intermediate",
		document: jn(t)
	};
}
function jn(e) {
	let t = wn(e);
	if (!Z(t) || t.version !== 1) throw Error("AI_SCHEMA_VERSION_INVALID");
	let n = bn(t.diagramType);
	if (t.diagramType !== void 0 && !n) throw Error("AI_DIAGRAM_TYPE_INVALID");
	if (!Array.isArray(t.nodes) || !Array.isArray(t.edges)) throw Error("AI_SCHEMA_COLLECTION_INVALID");
	if (t.nodes.length === 0 || t.nodes.length > 80 || t.edges.length > 120) throw Error("AI_SCHEMA_SIZE_INVALID");
	let r = /* @__PURE__ */ new Set(), i = t.nodes.map((e, t) => {
		if (!Z(e)) throw Error(`AI_NODE_INVALID:${t}`);
		let n = $(e.id, 64);
		if (!/^[a-zA-Z0-9_-]+$/.test(n) || r.has(n)) throw Error(`AI_NODE_ID_INVALID:${t}`);
		r.add(n);
		let i = $(e.shape, 32);
		if (!mn[i]) throw Error(`AI_NODE_SHAPE_INVALID:${i}`);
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
				fill: vn(a.fill, "#E8F1FF", !0),
				strokeColor: vn(a.strokeColor, "#5B8FF9"),
				strokeWidth: Q(a.strokeWidth, 1.5, 0, 8),
				strokeStyle: xn(a.strokeStyle),
				fontSize: Q(a.fontSize, 14, 10, 72),
				textColor: vn(a.textColor, "#273142")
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
			sourceAnchor: yn(e.sourceAnchor),
			targetAnchor: yn(e.targetAnchor),
			label: $(e.label, 120),
			style: {
				lineType: c,
				strokeColor: vn(s.strokeColor, "#697586"),
				strokeWidth: Q(s.strokeWidth, 1.5, .5, 8),
				strokeStyle: xn(s.strokeStyle),
				endMarker: s.endMarker === "none" ? "none" : "arrow"
			}
		};
	}), s = Cn(i, o);
	if (n && n !== "board") {
		let e = hn[n], t = s.find((t) => !e.has(t.shape));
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
var Mn = {
	top: [.5, 0],
	right: [1, .5],
	bottom: [.5, 1],
	left: [0, .5]
}, Nn = (e, t) => {
	let n = [e.x + e.width / 2, e.y + e.height / 2], r = [t.x + t.width / 2, t.y + t.height / 2], i = r[0] - n[0], a = r[1] - n[1];
	return Math.abs(i) > Math.abs(a) ? i >= 0 ? ["right", "left"] : ["left", "right"] : a >= 0 ? ["bottom", "top"] : ["top", "bottom"];
}, Pn = (e) => [e.x + e.width / 2, e.y + e.height / 2], Fn = (e, t) => {
	let n = Pn(e), r = Pn(t), i = r[0] - n[0], a = r[1] - n[1], o = i >= 0 ? "right" : "left", s = a >= 0 ? "bottom" : "top";
	return Math.abs(i) > Math.abs(a) ? [o, s] : [s, o];
}, In = (e, t, n) => {
	let [r, i] = Pn(n);
	switch (t) {
		case "top": return i <= e.y;
		case "right": return r >= e.x + e.width;
		case "bottom": return i >= e.y + e.height;
		case "left": return r <= e.x;
	}
}, Ln = (e, t, n, r, i) => {
	let a = [
		n,
		r,
		...Fn(e, t),
		"top",
		"right",
		"bottom",
		"left"
	].filter((n, r, i) => !!n && i.indexOf(n) === r && In(e, n, t));
	return a.find((e) => !i.has(e)) ?? a[0] ?? r;
}, Rn = (e) => {
	let t = new Map(e.nodes.map((e) => [e.id, e])), n = /* @__PURE__ */ new Map(), r = /* @__PURE__ */ new Map(), i = /* @__PURE__ */ new Map();
	return e.edges.forEach((e) => {
		let a = t.get(e.source), o = t.get(e.target);
		if (!a || !o) return;
		let s = Nn(a, o), c = n.get(a.id) ?? /* @__PURE__ */ new Set(), l = r.get(o.id) ?? /* @__PURE__ */ new Set(), u = Ln(a, o, e.sourceAnchor, s[0], c), d = Ln(o, a, e.targetAnchor, s[1], l);
		c.add(u), l.add(d), n.set(a.id, c), r.set(o.id, l), i.set(e.id, [u, d]);
	}), i;
}, zn = (e, t) => {
	switch (t) {
		case "top": return [e.x + e.width / 2, e.y];
		case "right": return [e.x + e.width, e.y + e.height / 2];
		case "bottom": return [e.x + e.width / 2, e.y + e.height];
		case "left": return [e.x, e.y + e.height / 2];
	}
}, Bn = (e) => {
	if (!e || typeof e != "object") return "";
	let t = e;
	return typeof t.text == "string" ? t.text : Array.isArray(t.children) ? t.children.map(Bn).join("") : "";
}, Vn = (e) => {
	if (!e || typeof e != "object") return;
	let t = e;
	if (typeof t.text == "string") return t;
	if (Array.isArray(t.children)) for (let e of t.children) {
		let t = Vn(e);
		if (t) return t;
	}
}, Hn = (e) => e.text ? Bn(e.text) : Array.isArray(e.cells) ? e.cells.map((e) => Bn(e.text)).filter(Boolean).join("\n") : Array.isArray(e.texts) ? e.texts.map((e) => Bn(e.text)).filter(Boolean).join("\n") : "", Un = (e) => {
	let t = Vn(e.text ?? e.cells?.find((e) => e.text)?.text ?? e.texts?.find((e) => e.text)?.text), n = Number(t?.["font-size"]);
	return {
		fontSize: Number.isFinite(n) ? _n(n, 10, 72) : 14,
		textColor: typeof t?.color == "string" && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color.toUpperCase() : "#273142"
	};
}, Wn = (e) => {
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
}, Gn = (e) => {
	if (!(!Array.isArray(e) || e.length < 2 || !Number.isFinite(e[0]) || !Number.isFinite(e[1]))) return Object.entries(Mn).reduce((t, n) => {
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
function Kn(e) {
	let t = [], n = /* @__PURE__ */ new Set();
	for (let r of e.children) {
		if (t.length >= 80) break;
		let e = r;
		if (e.type !== "geometry") continue;
		let i = gn.get(e.shape), a = Wn(e.points);
		if (!i || !a || !/^[a-zA-Z0-9_-]+$/.test(e.id)) continue;
		let o = Un(e);
		t.push({
			id: e.id,
			shape: i,
			...a,
			text: Hn(e).slice(0, 500),
			style: {
				fill: e.fill === "transparent" || /^#[0-9a-f]{6}$/i.test(e.fill) ? e.fill : "#E8F1FF",
				strokeColor: /^#[0-9a-f]{6}$/i.test(e.strokeColor) ? e.strokeColor : "#5B8FF9",
				strokeWidth: Q(e.strokeWidth, 1.5, 0, 8),
				strokeStyle: xn(e.strokeStyle),
				...o
			}
		}), n.add(e.id);
	}
	let r = [];
	for (let t of e.children) {
		if (r.length >= 120) break;
		let e = t;
		if (e.type !== "arrow-line" || !n.has(e.source?.boundId) || !n.has(e.target?.boundId)) continue;
		let i = e.shape === k.straight || e.shape === k.curve ? e.shape : k.elbow, a = Array.isArray(e.texts) ? e.texts.map((e) => Bn(e.text)).join("") : "";
		r.push({
			id: typeof e.id == "string" && /^[a-zA-Z0-9_-]+$/.test(e.id) ? e.id : `edge_${r.length + 1}`,
			source: e.source.boundId,
			target: e.target.boundId,
			sourceAnchor: Gn(e.source.connection),
			targetAnchor: Gn(e.target.connection),
			label: a.slice(0, 120),
			style: {
				lineType: i,
				strokeColor: /^#[0-9a-f]{6}$/i.test(e.strokeColor) ? e.strokeColor : "#697586",
				strokeWidth: Q(e.strokeWidth, 1.5, .5, 8),
				strokeStyle: xn(e.strokeStyle),
				endMarker: e.target.marker === O.none ? "none" : "arrow"
			}
		});
	}
	return {
		version: 1,
		nodes: t,
		edges: r
	};
}
var qn = (e) => e.type === "mind" || e.type === "mindmap", Jn = (e) => {
	let t = 0, n = (e) => {
		t += 1, Array.isArray(e.children) && e.children.forEach(n);
	};
	return e.forEach((e) => n(e)), t;
};
function Yn(e) {
	let t = e.children.filter(qn);
	return t.length ? { plaitValue: t.map((e) => JSON.parse(JSON.stringify(e))) } : Kn(e);
}
function Xn(e) {
	return "plaitValue" in e ? Jn(e.plaitValue) : e.nodes.length;
}
var Zn = 20, Qn = 8e3;
function $n({ description: e, history: t, currentBoard: n, mode: r }) {
	let i = [], a = 0;
	for (let e = t.length - 1; e >= 0 && i.length < Zn; --e) {
		let n = t[e].trim();
		if (n) {
			if (a + n.length > Qn) break;
			i.unshift(n), a += n.length;
		}
	}
	let o = i.length ? i.map((e, t) => `${t + 1}. ${e}`).join("\n") : "无，这是本轮会话的第一次提问。", s = JSON.stringify(n), c = Xn(n), l = r === "append" ? [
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
function er(e, t) {
	let n = [], r = Rn(e), i = /* @__PURE__ */ new Map();
	return e.nodes.forEach((e) => {
		let r = e.shape === "text", a = [[e.x, e.y], [e.x + e.width, e.y + e.height]], o = {
			"font-size": String(e.style.fontSize),
			color: e.style.textColor
		}, s = e.shape === "class" || e.shape === "interface", c = t && s ? F(t, a, mn[e.shape]) : ne(mn[e.shape], a, e.text, {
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
					text: T(i, r === 0 ? S.center : S.left, o)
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
		let o = Nn(t.source, a.source), [s, c] = r.get(e.id) ?? o, l = e.style.lineType === "straight" ? k.straight : e.style.lineType === "curve" ? k.curve : k.elbow, u = P(l, [zn(t.source, s), zn(a.source, c)], {
			boundId: t.element.id,
			connection: Mn[s],
			marker: O.none
		}, {
			boundId: a.element.id,
			connection: Mn[c],
			marker: e.style.endMarker === "none" ? O.none : O.arrow
		}, e.label ? [{
			text: T(e.label),
			position: .5
		}] : void 0, {
			strokeColor: e.style.strokeColor,
			strokeWidth: e.style.strokeWidth
		});
		u.strokeStyle = e.style.strokeStyle, n.push(u);
	}), n;
}
// src/cards/DrawingBoard/LakexAIBoardAssistant.tsx
var tr = {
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
function nr({ ai: t, board: n, locale: r, dark: i, toolbarHost: a, overlayHost: o, onOpen: s, onApply: c }) {
	let l = tr[r], [u, d] = e.useState(!1), [f, p] = e.useState(""), [m, h] = e.useState("replace"), [g, _] = e.useState(!1), [v, y] = e.useState(""), [b, x] = e.useState(null), [S, C] = e.useState([]), w = e.useRef(null), T = e.useRef(null), E = e.useRef(0), D = e.useRef(null), ee = e.useCallback((e) => {
		D.current !== null && window.clearTimeout(D.current), x(e), D.current = window.setTimeout(() => {
			x(null), D.current = null;
		}, 3200);
	}, []), O = e.useCallback(() => {
		E.current += 1, T.current?.controller.abort(), T.current = null, _(!1), d(!1), y("");
	}, []);
	e.useEffect(() => () => {
		T.current?.controller.abort(), D.current !== null && window.clearTimeout(D.current);
	}, []), e.useEffect(() => {
		if (!u) return;
		let e = window.requestAnimationFrame(() => w.current?.focus()), t = (e) => {
			e.key === "Escape" && O();
		};
		return document.addEventListener("keydown", t, !0), () => {
			window.cancelAnimationFrame(e), document.removeEventListener("keydown", t, !0);
		};
	}, [O, u]);
	let k = e.useCallback(async () => {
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
			let o = Yn(n), s = $n({
				description: e,
				history: S,
				currentBoard: o,
				mode: m
			}), u = await t.generate({
				description: e,
				systemPrompt: pn,
				contextPrompt: s,
				history: S,
				currentBoard: o,
				locale: r,
				signal: i.signal
			});
			if (i.signal.aborted || T.current?.id !== a) return;
			let f = An(u);
			c(f.kind === "native" ? f.elements : er(f.document, n), m), C((t) => [...t, e].slice(-20)), d(!1), p(""), ee({
				type: "success",
				message: l.success
			});
		} catch (e) {
			if (i.signal.aborted || T.current?.id !== a) return;
			let t = e instanceof Error ? e.message : "", n = t.startsWith("AI_") || t.includes("JSON") ? l.invalid : t || l.failed;
			y(n), ee({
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
		ee,
		l
	]), A = n ? Xn(Yn(n)) : 0, j = a ? H(/* @__PURE__ */ B("div", {
		className: "lakex-ai-board-trigger-wrap",
		children: /* @__PURE__ */ B("button", {
			type: "button",
			className: "lakex-ai-board-trigger",
			title: l.tooltip,
			"data-tooltip": l.tooltip,
			"aria-label": l.tooltip,
			"aria-expanded": u,
			onClick: () => {
				s?.(), y(""), A === 0 && S.length && C([]), d(!0);
			},
			children: /* @__PURE__ */ B("svg", {
				"aria-hidden": "true",
				viewBox: "0 0 24 24",
				children: /* @__PURE__ */ B("use", {
					href: `#icon-ai-board-${i ? "dark" : "default"}`,
					xlinkHref: `#icon-ai-board-${i ? "dark" : "default"}`
				})
			})
		})
	}), a) : null, M = u && o ? H(/* @__PURE__ */ B("div", {
		className: "lakex-ai-board-overlay",
		role: "presentation",
		onPointerDown: (e) => {
			e.stopPropagation(), e.target === e.currentTarget && O();
		},
		children: /* @__PURE__ */ V("section", {
			className: "lakex-ai-board-dialog",
			role: "dialog",
			"aria-modal": "true",
			"aria-labelledby": "lakex-ai-board-title",
			children: [
				/* @__PURE__ */ V("header", {
					className: "lakex-ai-board-dialog__header",
					children: [/* @__PURE__ */ V("div", { children: [/* @__PURE__ */ B("h3", {
						id: "lakex-ai-board-title",
						children: l.title
					}), /* @__PURE__ */ B("p", { children: l.description })] }), /* @__PURE__ */ B("button", {
						type: "button",
						className: "lakex-ai-board-dialog__close",
						"aria-label": l.cancel,
						onClick: O,
						children: "×"
					})]
				}),
				/* @__PURE__ */ B("textarea", {
					ref: w,
					value: f,
					maxLength: 4e3,
					placeholder: l.placeholder,
					disabled: g,
					onChange: (e) => {
						p(e.target.value), v && y("");
					},
					onKeyDown: (e) => {
						e.stopPropagation(), e.key === "Enter" && (e.metaKey || e.ctrlKey) && (e.preventDefault(), k());
					}
				}),
				/* @__PURE__ */ V("div", {
					className: "lakex-ai-board-dialog__options",
					children: [/* @__PURE__ */ V("label", { children: [/* @__PURE__ */ B("input", {
						type: "radio",
						name: "lakex-ai-board-mode",
						value: "replace",
						checked: m === "replace",
						disabled: g,
						onChange: () => h("replace")
					}), A ? l.modify : l.replace] }), /* @__PURE__ */ V("label", { children: [/* @__PURE__ */ B("input", {
						type: "radio",
						name: "lakex-ai-board-mode",
						value: "append",
						checked: m === "append",
						disabled: g,
						onChange: () => h("append")
					}), l.append] })]
				}),
				/* @__PURE__ */ V("div", {
					className: "lakex-ai-board-dialog__memory",
					children: [/* @__PURE__ */ V("div", { children: [/* @__PURE__ */ B("span", { children: l.memory(S.length) }), /* @__PURE__ */ B("span", { children: l.boardContext(A) })] }), /* @__PURE__ */ B("button", {
						type: "button",
						disabled: g || S.length === 0,
						onClick: () => C([]),
						children: l.resetMemory
					})]
				}),
				!t && /* @__PURE__ */ B("p", {
					className: "lakex-ai-board-dialog__notice",
					children: l.missing
				}),
				v && /* @__PURE__ */ B("p", {
					className: "lakex-ai-board-dialog__error",
					role: "alert",
					children: v
				}),
				/* @__PURE__ */ V("footer", {
					className: "lakex-ai-board-dialog__footer",
					children: [/* @__PURE__ */ B("span", { children: l.shortcut }), /* @__PURE__ */ V("div", { children: [/* @__PURE__ */ B("button", {
						type: "button",
						onClick: O,
						children: g ? l.cancelGenerating : l.cancel
					}), /* @__PURE__ */ B("button", {
						type: "button",
						className: "lakex-ai-board-dialog__generate",
						disabled: g || !f.trim() || !t,
						onClick: () => void k(),
						children: g ? l.generating : l.generate
					})] })]
				})
			]
		})
	}), o) : null, te = b && o ? H(/* @__PURE__ */ V("div", {
		className: "lakex-ai-board-toast",
		"data-type": b.type,
		role: b.type === "error" ? "alert" : "status",
		children: [/* @__PURE__ */ B("span", {
			"aria-hidden": "true",
			children: b.type === "success" ? "✓" : "!"
		}), b.message]
	}), o) : null;
	return /* @__PURE__ */ V(z, { children: [
		j,
		M,
		te
	] });
}
// src/cards/DrawingBoard/LakexQuickShapePicker.tsx
var rr = 248, ir = 320, ar = 8, or = [
	"basic",
	"flowchart",
	"smart"
];
function sr({ locale: t, anchor: n, recent: r, sourceShape: i, onPick: a, onClose: o }) {
	let s = t === "zh-CN", c = e.useRef(null), [l, u] = e.useState(null);
	e.useLayoutEffect(() => {
		let e = c.current;
		if (!e) return;
		let t = Math.min(e.offsetHeight, ir), r = Math.min(Math.max(ar, n.x + ar), window.innerWidth - rr - ar), i = Math.min(Math.max(ar, n.y), Math.max(ar, window.innerHeight - t - ar));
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
		for (let t of lt) {
			let n = t.shapes.find((t) => t.pointer === e);
			if (n) return n;
		}
		return null;
	}).filter((e) => e !== null).slice(0, 7), f = (e, t) => {
		let n = s ? e.zh : e.en;
		return /* @__PURE__ */ B("button", {
			type: "button",
			className: "lakex-quick-shape__item",
			title: n,
			"aria-label": n,
			onPointerDown: (e) => e.stopPropagation(),
			onClick: () => a(e.pointer),
			children: /* @__PURE__ */ B(ut, { pointer: e.pointer })
		}, t);
	};
	return H(/* @__PURE__ */ V("div", {
		ref: c,
		className: "lakex-quick-shape",
		"data-lakex-quick-shape": !0,
		role: "dialog",
		"aria-label": s ? "选择图形" : "Choose shape",
		style: {
			left: l?.left ?? n.x,
			top: l?.top ?? n.y,
			width: rr,
			maxHeight: ir,
			visibility: l ? "visible" : "hidden"
		},
		onPointerDown: (e) => e.stopPropagation(),
		children: [d.length > 0 && /* @__PURE__ */ V("section", {
			className: "lakex-quick-shape__section",
			children: [/* @__PURE__ */ B("div", {
				className: "lakex-quick-shape__title",
				children: s ? "最近使用" : "Recently used"
			}), /* @__PURE__ */ B("div", {
				className: "lakex-quick-shape__grid",
				children: d.map((e, t) => f(e, `recent-${e.pointer}-${t}`))
			})]
		}), or.map((e) => {
			let t = lt.find((t) => t.key === e);
			return t ? /* @__PURE__ */ V("section", {
				className: "lakex-quick-shape__section",
				children: [/* @__PURE__ */ B("div", {
					className: "lakex-quick-shape__title",
					children: s ? t.zh : t.en
				}), /* @__PURE__ */ B("div", {
					className: "lakex-quick-shape__grid",
					children: t.shapes.map((e, n) => f(e, `${t.key}-${e.pointer}-${n}`))
				})]
			}, t.key) : null;
		})]
	}), document.body);
}
// src/cards/DrawingBoard/DrawnixBoardCore.tsx
var cr = "lake-notes-v3.board-recent-shapes", lr = 7, ur = ".draw-toolbar, .lakex-shape-catalog, .lakex-material-library, .lakex-drawnix-export, [data-lakex-quick-shape], [data-lakex-ai-board]";
function dr() {
	try {
		let e = JSON.parse(window.localStorage.getItem(cr) || "[]");
		return Array.isArray(e) ? e.filter((e) => typeof e == "string").slice(0, lr) : [];
	} catch {
		return [];
	}
}
function fr(e) {
	try {
		window.localStorage.setItem(cr, JSON.stringify(e));
	} catch {}
}
var pr = (e) => {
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
}, mr = (e, t, n) => {
	let r = e, i = { ...r };
	return r.points && (i.points = r.points.map(([e, r]) => [e + t, r + n])), r.children && (i.children = r.children.map((e) => mr(e, t, n))), i;
}, hr = (e, t) => {
	if (!e.children.length) return t;
	let n = pr(t);
	if (!n) return t;
	let r = null;
	try {
		r = g(e, e.children, !0);
	} catch {
		r = pr(e.children);
	}
	if (!r || !r.width && !r.height) return t;
	let i = r.x + r.width + 120 - n.x, a = r.y + r.height / 2 - (n.y + n.height / 2);
	return t.map((e) => mr(e, i, a));
}, gr = (e, t, n) => {
	let r = P(k.straight, [t, n], { marker: O.none }, { marker: O.arrow });
	u.insertNode(e, r, [e.children.length]);
}, _r = {
	top: [.5, 0],
	right: [1, .5],
	bottom: [.5, 1],
	left: [0, .5]
}, vr = (e, t) => {
	let [n, r] = e.points;
	switch (t) {
		case "top": return [(n[0] + r[0]) / 2, n[1]];
		case "right": return [r[0], (n[1] + r[1]) / 2];
		case "bottom": return [(n[0] + r[0]) / 2, r[1]];
		case "left": return [n[0], (n[1] + r[1]) / 2];
	}
}, yr = (e, t, n, r, i) => {
	let a = P(k.straight, [vr(t, r), vr(n, i)], {
		boundId: t.id,
		connection: _r[r],
		marker: O.none
	}, {
		boundId: n.id,
		connection: _r[i],
		marker: O.arrow
	});
	u.insertNode(e, a, [e.children.length]);
}, br = .8, xr = (e, t) => [t[0] + (e[0] - t[0]) * br, t[1] + (e[1] - t[1]) * br], Sr = (e, t, n, r) => {
	let i = F(e, t, n), a = T(r, S.center, { "font-size": "12" }), o;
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
}, Cr = (e, t, n) => {
	let r = n === "zh-CN";
	if (t === "flowchart") {
		let t = (e) => xr(e, [540, 370]), n = Sr(e, [t([460, 120]), t([620, 180])], M.terminal, r ? "开始" : "Start"), i = Sr(e, [t([460, 250]), t([620, 320])], M.process, r ? "处理" : "Process"), a = Sr(e, [t([460, 390]), t([620, 490])], M.decision, r ? "判断" : "Decision"), o = Sr(e, [t([460, 560]), t([620, 620])], M.terminal, r ? "结束" : "End");
		yr(e, n, i, "bottom", "top"), yr(e, i, a, "bottom", "top"), yr(e, a, o, "bottom", "top");
	} else if (t === "uml") {
		let t = (e) => xr(e, [625, 315]), n = Sr(e, [t([230, 245]), t([350, 365])], N.actor, r ? "用户" : "User"), i = Sr(e, [t([470, 260]), t([670, 350])], N.useCase, r ? "提交申请" : "Submit request"), a = Sr(e, [t([790, 205]), t([1020, 405])], N.class, r ? "申请服务" : "Request service");
		yr(e, n, i, "right", "left"), yr(e, i, a, "right", "left");
	} else if (t === "mindmap") {
		let t = R(e, [600, 320]);
		I.insertMind(e, t);
	}
};
function wr(t) {
	let [n, r] = e.useState(() => typeof window < "u" && window.matchMedia("(prefers-color-scheme: dark)").matches);
	return e.useEffect(() => {
		if (!t || typeof window > "u") return;
		let e = window.matchMedia("(prefers-color-scheme: dark)"), n = () => r(e.matches);
		return n(), e.addEventListener?.("change", n), () => e.removeEventListener?.("change", n);
	}, [t]), n;
}
function Tr({ value: n, readOnly: r, locale: o, theme: d, ai: m, onChange: h, onViewportPersist: g, fitOnInit: v, materialStorage: S }) {
	let w = e.useRef(null), T = e.useRef(null), O = e.useRef(null), k = e.useRef(!1), [M, N] = e.useState(null);
	e.useEffect(() => {
		if (!M) return;
		let e = window.setTimeout(() => {
			try {
				Ze(M);
			} catch (e) {
				console.warn("[lakex] mind marker emoji migration failed", e);
			}
		}, 250);
		return () => window.clearTimeout(e);
	}, [M]), e.useEffect(() => {
		M && (M.options.readonly = !!r);
	}, [M, r]);
	let [P, F] = e.useState(!1), [ne, ae] = e.useState(null), [L, oe] = e.useState(!1), [R, ce] = e.useState(null), [le, ue] = e.useState(() => dr()), H = e.useRef(null);
	e.useEffect(() => {
		if (!M || r) return;
		let e = (e) => e instanceof Element && !!e.closest(ur), t = (t) => {
			t.button !== 0 || e(t.target) ? H.current = null : H.current = {
				ids: new Set(M.children.map((e) => e.id)),
				selectionMode: a.getPointer(M) === c.selection
			};
		}, n = (t) => {
			let n = H.current;
			H.current = null, n?.selectionMode && !e(t.target) && window.setTimeout(() => {
				let e = T.current;
				if (!e || e !== M) return;
				let r = e.children.filter((e) => {
					let t = e;
					return !n.ids.has(t.id) && te.isGeometry(t) && !te.isText(t);
				});
				r.length === 1 && ce({
					x: t.clientX,
					y: t.clientY,
					elementId: r[0].id
				});
			}, 0);
		};
		return document.addEventListener("pointerdown", t, !0), document.addEventListener("pointerup", n, !0), () => {
			document.removeEventListener("pointerdown", t, !0), document.removeEventListener("pointerup", n, !0);
		};
	}, [M, r]), e.useEffect(() => {
		if (M && !r) return ie(M, {
			hoverPreview: !1,
			requestShapeChoice: (e) => {
				ce({
					x: e.clientX,
					y: e.clientY,
					commit: (t) => e.commit(t),
					sourceShape: e.shapeElement.shape
				});
			}
		}), () => ie(M, null);
	}, [M, r]);
	let pe = e.useCallback((e) => {
		ue((t) => {
			let n = [e, ...t.filter((t) => t !== e)].slice(0, lr);
			return fr(n), n;
		});
	}, []), ge = e.useCallback((e) => {
		let t = R;
		if (ce(null), !t) return;
		let n = e;
		if (t.commit) t.commit(n);
		else if (t.elementId) {
			let e = T.current;
			if (e) {
				let r = e.children.find((e) => e.id === t.elementId);
				r && (p(e), f(e, r), j.switchGeometryShape(e, n), re(e, n));
			}
		}
		pe(e);
	}, [R, pe]), _e = e.useCallback(() => {
		let e = R;
		ce(null), e?.commit?.();
	}, [R]), ve = e.useRef(!1), ye = e.useRef(null), be = e.useRef(0), xe = e.useRef(null), Se = e.useRef(null), Ce = e.useRef(null), we = e.useRef(null), Te = wr(d === "system"), U = d === "dark" || d === "system" && Te, Ee = U ? l.dark : l.default, De = o === "zh-CN" ? "zh" : "en";
	e.useEffect(() => () => {
		Ce.current?.(), Ce.current = null;
	}, []), e.useEffect(() => {
		T.current && i.updateThemeColor(T.current, Ee);
	}, [Ee]), e.useEffect(() => {
		if (!M || r || typeof window > "u") return;
		let e = (e) => {
			let t = w.current, n = e.composedPath();
			t && n.some((e) => e instanceof Node && t.contains(e)) ? k.current = !0 : n.some((e) => e instanceof Element && !!e.closest(".plait-board-attached")) || (k.current = !1);
		}, t = (e) => {
			if (e.key !== "Delete" && e.key !== "Backspace" || !k.current && !a.isFocus(M)) return;
			let t = e.target instanceof Element ? e.target : null, n = w.current, r = t?.closest("input, textarea, select, [contenteditable=\"true\"]");
			t?.matches("input, textarea, select") || r && n?.contains(r) || (e.preventDefault(), e.stopImmediatePropagation(), M.globalKeyDown(e), M.keyDown(e));
		};
		return window.addEventListener("pointerdown", e, !0), window.addEventListener("keydown", t, !0), () => {
			window.removeEventListener("pointerdown", e, !0), window.removeEventListener("keydown", t, !0), k.current = !1;
		};
	}, [M, r]), e.useEffect(() => {
		P && document.dispatchEvent(new KeyboardEvent("keydown", {
			key: "Escape",
			bubbles: !0
		}));
	}, [P]);
	let Oe = n?.plaitValue || [], W = JSON.stringify(Oe), [ke, Ae] = e.useState(Oe), je = e.useRef(W), Me = e.useRef(/* @__PURE__ */ new Set()), Ne = n?.plaitViewport;
	e.useEffect(() => {
		W !== je.current && (Me.current.delete(W) || (je.current = W, Ae(Oe)));
	}, [Oe, W]), e.useEffect(() => {
		if (!M) return;
		let e = w.current;
		if (!e) return;
		let t = window.requestAnimationFrame(() => me(M, e));
		return () => window.cancelAnimationFrame(t);
	}, [M, ke]), e.useEffect(() => {
		if (!M) return;
		let e = w.current;
		if (e) return he(M, e);
	}, [M]);
	let G = e.useCallback((e) => {
		if (!h || typeof window > "u") return;
		ye.current !== null && window.clearTimeout(ye.current);
		let t = ++be.current;
		ye.current = window.setTimeout(() => {
			x(e, { padding: 16 }).then((e) => {
				t === be.current && e && h({ previewImage: e });
			}).catch(() => {});
		}, 250);
	}, [h]);
	e.useEffect(() => () => {
		ye.current !== null && window.clearTimeout(ye.current), xe.current !== null && window.cancelAnimationFrame(xe.current), Se.current !== null && window.cancelAnimationFrame(Se.current);
	}, []);
	let Pe = (e) => {
		ve.current || (ve.current = !0, window.setTimeout(() => {
			ve.current = !1;
			for (let t of e.children) {
				let n = t;
				n.shape === A.text && n.autoSize !== !0 && u.setNode(e, { autoSize: !0 }, a.findPath(e, t));
			}
		}, 0));
	}, Fe = e.useCallback(() => {
		let e = T.current;
		e && typeof window < "u" && window.setTimeout(() => {
			window.requestAnimationFrame(() => {
				let t = document.querySelector(".popup-font-size__input"), n = Number(t?.value);
				!Number.isFinite(n) || n <= 0 || (y(e).forEach((t) => {
					let r = E(t);
					if (!r.length) return;
					let i = t.data?.topic ?? t.text, a = i ? de.getMarksByElement(i) : {}, o = 14;
					try {
						o = se(t) ?? o;
					} catch {}
					Number(a["font-size"] ?? o) !== n && fe.setFontSize(e, String(n), o, r);
				}), window.requestAnimationFrame(() => {
					y(e).forEach((e) => {
						D(e).forEach((e) => e.updateRectangle());
					});
				}));
			});
		}, 0);
	}, []);
	e.useEffect(() => {
		if (!M) return;
		let e = (e) => !!(e instanceof Element ? e : null)?.closest(".popup-font-size, .popup-font-size__stepper-button"), t = (t) => {
			e(t.target) && Fe();
		}, n = (t) => {
			e(t.target) && Fe();
		}, r = (t) => {
			t.key === "Enter" && e(t.target) && Fe();
		};
		return document.addEventListener("pointerup", t, !0), document.addEventListener("blur", n, !0), document.addEventListener("keydown", r, !0), () => {
			document.removeEventListener("pointerup", t, !0), document.removeEventListener("blur", n, !0), document.removeEventListener("keydown", r, !0);
		};
	}, [M, Fe]);
	let Ie = (e) => {
		let t = (e instanceof Element ? e : null)?.closest(".draw-toolbar [title]");
		return t?.getAttribute("title") === "形状" || t?.getAttribute("title") === "Shape";
	}, Le = (e) => {
		let t = e instanceof Element ? e : e instanceof Node ? e.parentElement : null;
		return t?.closest(".plait-board-container") ? !t.closest(".draw-toolbar, .plait-board-attached, [role=dialog], [data-lakex-shape-catalog]") : !1;
	}, ze = (e, t) => {
		let n = T.current;
		if (!n) return null;
		let r = a.getBoardContainer(n).getBoundingClientRect(), i = b(n) ?? [0, 0], o = n.viewport.zoom || 1;
		return [i[0] + (e - r.left) / o, i[1] + (t - r.top) / o];
	}, K = () => ne ? ze(ne.x, ne.y) : null, Be = () => {
		let e = T.current, t = K();
		e && t && j.insertText(e, t, o === "zh-CN" ? "文本" : "Text");
	}, Ve = () => {
		let e = T.current, t = K();
		e && t && j.insertGeometry(e, [t, [t[0] + 160, t[1] + 88]], A.roundRectangle);
	}, He = () => {
		let e = T.current, t = K();
		e && t && gr(e, t, [t[0] + 180, t[1]]);
	}, Ue = (e, t) => {
		let n = T.current, r = ze(e, t);
		if (!n || !r) return !1;
		if (!y(n).length) {
			let e = _(n, r);
			e && (p(n), f(n, e));
		}
		return O.current?.captureSelection() ?? y(n).length > 0;
	}, We = e.useCallback((e, t) => {
		let n = T.current;
		if (!n || !e.length) return;
		let r = t === "append" ? hr(n, e) : e;
		p(n), s.withNewBatch(n, () => {
			if (t === "replace") for (let e = n.children.length - 1; e >= 0; --e) u.removeNode(n, [e]);
			r.forEach((e) => {
				e.type === "mind" || e.type === "mindmap" ? I.insertMind(n, e) : u.insertNode(n, e, [n.children.length]);
			});
		}), window.requestAnimationFrame(() => {
			window.requestAnimationFrame(() => {
				T.current === n && i.fitViewport(n);
			});
		});
	}, []);
	return /* @__PURE__ */ V("div", {
		ref: w,
		className: `lakex-drawnix-core ${r ? "lakex-drawnix-core--readonly" : ""}`,
		"data-theme": U ? "dark" : "light",
		"data-prevent-swipe": !0,
		onPointerDownCapture: (e) => {
			if (e.button === 2 && Le(e.target)) {
				e.preventDefault(), e.stopPropagation(), Ue(e.clientX, e.clientY);
				return;
			}
			if (Ie(e.target)) {
				e.preventDefault(), e.stopPropagation(), T.current && (u.setSelection(T.current, null), ee(T.current, C.drawing), i.updatePointerType(T.current, A.rectangle)), F((e) => !e);
				return;
			}
			let t = e.target;
			P && !t?.closest("[data-lakex-shape-catalog]") && F(!1);
		},
		onClickCapture: (e) => {
			Ie(e.target) && (e.preventDefault(), e.stopPropagation());
		},
		onContextMenuCapture: (e) => {
			Le(e.target) && (e.preventDefault(), e.stopPropagation(), k.current = !0, oe(Ue(e.clientX, e.clientY)), F(!1), ae({
				x: e.clientX,
				y: e.clientY
			}));
		},
		onKeyDownCapture: (e) => {
			if (e.key !== "Enter" && e.key !== "Backspace" && e.key !== "Delete" || !e.target?.closest(".slate-editable-container")) return;
			let t = T.current, n = t?.viewport.origination ?? (t ? b(t) : null);
			if (t && n) {
				let e = a.getBoardContainer(t), r = a.getHost(t), i = e.matches(".viewport-container") ? e : e.querySelector(".viewport-container");
				we.current = {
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
			let t = e.target?.closest(".slate-editable-container, input, textarea, select"), n = !!t && !!w.current?.contains(t);
			if ((e.key === "Delete" || e.key === "Backspace") && n && e.stopPropagation(), (e.key === "Enter" || e.key === "Backspace" || e.key === "Delete") && n) {
				e.key === "Enter" && (e.stopPropagation(), e.nativeEvent.stopImmediatePropagation());
				let t = we.current;
				if (we.current = null, t && typeof window < "u") {
					Ce.current?.();
					let e = () => {
						if (T.current !== t.board) return;
						let e = t.board.viewport.origination ?? b(t.board);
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
						e(), c(), Ce.current === c && (Ce.current = null);
					}, 360), Ce.current = c;
				}
			}
		},
		onKeyUp: (e) => {
			if (e.key !== "Enter" && e.key !== "Backspace" && e.key !== "Delete") return;
			let t = e.target?.closest(".slate-editable-container, input, textarea, select");
			t && w.current?.contains(t) && (e.stopPropagation(), e.nativeEvent.stopImmediatePropagation());
		},
		children: [
			/* @__PURE__ */ B(t, {
				value: ke,
				viewport: Ne,
				theme: { themeColorMode: Ee },
				initialLanguage: De,
				initialToolState: { pointer: c.selection },
				tutorial: !1,
				afterInit: (e) => {
					T.current = e, Re(e), N(e), e.options.readonly = !!r, i.updateThemeColor(e, Ee);
					let t = n?.preset;
					!r && t && t !== "drawing" && !n?.presetInitialized && e.children.length === 0 ? xe.current = window.requestAnimationFrame(() => {
						xe.current = null, T.current !== e || e.children.length > 0 || (Cr(e, t, o), h?.({ presetInitialized: !0 }), Se.current = window.requestAnimationFrame(() => {
							Se.current = null, T.current === e && i.fitViewport(e);
						}));
					}) : v && n?.plaitViewport == null && e.children.length > 0 && (Se.current = window.requestAnimationFrame(() => {
						Se.current = null, T.current === e && e.children.length > 0 && i.fitViewport(e);
					})), Pe(e), G(e);
				},
				onChange: () => {
					T.current && Pe(T.current);
				},
				onValueChange: (e) => {
					let t = JSON.stringify(e);
					je.current = t;
					let n = Me.current;
					if (n.add(t), n.size > 50) {
						let e = n.values().next().value;
						e && n.delete(e);
					}
					Ae(e), T.current && (Pe(T.current), G(T.current)), h?.({
						version: 2,
						engine: "drawnix",
						plaitValue: e
					});
				},
				onViewportChange: (e) => {
					g?.(e);
				}
			}, De),
			/* @__PURE__ */ B(gt, {
				board: M,
				isZh: o === "zh-CN",
				rootRef: w
			}),
			!r && /* @__PURE__ */ V(z, { children: [
				/* @__PURE__ */ B(Rt, {
					board: M,
					isZh: o === "zh-CN",
					dark: U,
					rootRef: w
				}),
				/* @__PURE__ */ B(dt, {
					board: M,
					locale: o,
					open: P,
					onClose: () => F(!1)
				}),
				/* @__PURE__ */ B(en, {
					ref: O,
					board: M,
					locale: o,
					dark: U,
					toolbarHost: w.current?.querySelector(".draw-toolbar .stack_horizontal") ?? null,
					onOpen: () => F(!1),
					materialStorage: S
				}),
				/* @__PURE__ */ B(nr, {
					ai: m,
					board: M,
					locale: o,
					dark: U,
					toolbarHost: w.current?.querySelector(".draw-toolbar .stack_horizontal") ?? null,
					overlayHost: w.current,
					onOpen: () => F(!1),
					onApply: We
				}),
				/* @__PURE__ */ B(pt, {
					board: M,
					locale: o,
					toolbarHost: w.current?.querySelector(".draw-toolbar .stack_horizontal") ?? null
				}),
				/* @__PURE__ */ B(tn, {
					board: M,
					locale: o,
					dark: U,
					hasContextSelection: L,
					position: ne,
					onClose: () => {
						ae(null), oe(!1);
					},
					onAddText: Be,
					onAddShape: Ve,
					onAddLine: He,
					onAddToMaterialLibrary: () => O.current?.addSelectionToLibrary() ?? !1
				}),
				R && /* @__PURE__ */ B(sr, {
					locale: o,
					anchor: {
						x: R.x,
						y: R.y
					},
					recent: le,
					sourceShape: R.sourceShape,
					onPick: ge,
					onClose: _e
				})
			] })
		]
	});
}
export { Tr as default };
