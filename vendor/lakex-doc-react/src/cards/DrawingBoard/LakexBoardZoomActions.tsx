import React from "react";
import { createPortal } from "react-dom";
import { BoardTransforms, type PlaitBoard } from "@plait/core";

/**
 * 画板右上角缩放控件左侧的按钮（261222 用户点单）：
 * 「实际尺寸（1:1）」与「自适应（fitViewport）」，以及 261223 起排最左的「手形工具」。
 * 原来它们在右键菜单里；这是画板级能力（与所选元素无关）⇒ 跟 zoom 放一起。
 * 通过 portal 注入 Drawnix 的 .zoom-toolbar .stack_horizontal，用 order:-1 排在缩放前面。
 * 261223 用户：手形工具放最左侧（便宜点击）→ DOM 顺序 hand → actual → fit。
 */
interface Props {
  board: PlaitBoard | null;
  isZh: boolean;
  rootRef: React.RefObject<HTMLDivElement | null>;
}

function findDrawTool(root: HTMLElement | null, prefixes: string[]): HTMLInputElement | null {
  if (!root) return null;
  for (const input of root.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    const label = input.getAttribute("aria-label") ?? "";
    if (prefixes.some((prefix) => label.startsWith(prefix))) return input;
  }
  return null;
}

/** 原 Drawnix 工具是 <label><input type=radio>，靠 pointer 事件切 active tool；dispatch 这段事件即可切工具。 */
function activateDrawTool(input: HTMLInputElement): void {
  const target = input.closest<HTMLElement>("label") ?? input;
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click"]) {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse" }));
  }
}

export default function LakexBoardZoomActions({ board, isZh, rootRef }: Props) {
  const [host, setHost] = React.useState<HTMLElement | null>(null);
  const [handActive, setHandActive] = React.useState(false);

  React.useEffect(() => {
    if (!board) return;
    let frame = 0;
    let stop = false;
    const find = () => {
      if (stop) return;
      const next = rootRef.current?.querySelector<HTMLElement>(".zoom-toolbar .stack_horizontal") ?? null;
      setHost((prev) => (prev === next ? prev : next));
      if (!next) frame = window.requestAnimationFrame(find);
    };
    find();
    return () => {
      stop = true;
      window.cancelAnimationFrame(frame);
    };
  }, [board, rootRef]);

  React.useEffect(() => {
    if (!board || !host) return;
    const sync = () => setHandActive(!!findDrawTool(rootRef.current, ["手形工具", "Hand"])?.checked);
    sync();
    const timer = window.setInterval(sync, 200);
    return () => window.clearInterval(timer);
  }, [board, host, rootRef]);

  const toggleHand = () => {
    const hand = findDrawTool(rootRef.current, ["手形工具", "Hand"]);
    if (!hand) return;
    if (hand.checked) {
      const selection = findDrawTool(rootRef.current, ["选择", "Selection"]);
      if (selection) activateDrawTool(selection);
    } else {
      activateDrawTool(hand);
    }
    window.setTimeout(() => setHandActive(!!findDrawTool(rootRef.current, ["手形工具", "Hand"])?.checked), 60);
  };

  if (!board || !host) return null;

  const labels = isZh
    ? { actual: "实际尺寸", actualTitle: "实际尺寸（100%） — Cmd+0", fit: "自适应", fitTitle: "自适应 — Cmd+Shift+=", hand: "手形工具 — H" }
    : { actual: "Actual size", actualTitle: "Actual size (100%) — Cmd+0", fit: "Fit", fitTitle: "Fit to canvas — Cmd+Shift+=", hand: "Hand — H" };

  return createPortal(
    <>
      <button
        type="button"
        className="tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action"
        data-lakex-zoom-action="hand"
        data-active={handActive ? "true" : undefined}
        aria-pressed={handActive}
        title={labels.hand}
        aria-label={labels.hand}
        onClick={toggleHand}
      >
        <div className="tool-icon__icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">
            <g stroke="none" fill="currentColor"><path d="M8.44583468,0.500225887 C9.07406934,0.510185679 9.54739531,0.839591366 9.86192311,1.34305279 C9.89696656,1.39914649 9.92878401,1.45492964 9.9576026,1.50991157 L9.9576026,1.50991157 L10.0210033,1.64201027 L10.061978,1.62350755 C10.1972891,1.56834247 10.3444107,1.53218464 10.5027907,1.51755353 L10.5027907,1.51755353 L10.6649031,1.51019133 C11.4883708,1.51019133 12.0208782,1.99343346 12.3023042,2.66393278 C12.3903714,2.87392911 12.4344191,3.10047818 12.4339446,3.3257952 L12.4339446,3.3257952 L12.4360033,3.80501027 L12.5160535,3.78341501 C12.6124478,3.76124046 12.7138812,3.74739854 12.820201,3.74250274 L12.820201,3.74250274 L12.9833264,3.74194533 C13.6121166,3.7657478 14.0645887,4.0801724 14.3087062,4.56112689 C14.4521117,4.8436609 14.4987984,5.11349437 14.4999262,5.33449618 L14.4999262,5.33449618 L14.3922653,12.049414 C14.3784752,12.909177 14.0717787,13.7360948 13.5212406,14.3825228 C13.4055676,14.5183496 13.2843697,14.643961 13.1582361,14.7596335 C12.4634771,15.3967716 11.755103,15.6538706 11.1897396,15.7000055 L11.1897396,15.7000055 L7.4723083,15.6798158 C7.14276373,15.634268 6.81580098,15.5154267 6.49455235,15.3472501 C6.25643701,15.2225944 6.06881706,15.0975452 5.88705731,14.9494308 L5.88705731,14.9494308 L2.55198782,11.500873 C2.39559475,11.3769079 2.17626793,11.1748532 1.9548636,10.9139403 C1.57867502,10.4706225 1.33501976,10.0139923 1.30330257,9.52833025 C1.28093191,9.18578476 1.37200912,8.85641102 1.5826788,8.56872564 C1.82538833,8.23725279 2.12881965,8.02107162 2.47470569,7.92957033 C2.95807982,7.80169771 3.42705723,7.92468989 3.86509644,8.18731167 C4.04431391,8.29475961 4.1816109,8.40304483 4.26225571,8.47866867 L4.26225571,8.47866867 L4.61400328,8.79701027 L4.57247249,3.59275349 L4.57628524,3.46204923 C4.5897691,3.23444442 4.64087578,2.95701848 4.75937106,2.66961597 C5.01017272,2.06131302 5.49670227,1.64692543 6.21363856,1.60818786 C6.44223508,1.59583681 6.65042099,1.62176802 6.83696985,1.68057551 L6.83696985,1.68057551 L6.86400328,1.69001027 C6.88501862,1.63593052 6.90764242,1.58175442 6.9331867,1.52672633 L6.9331867,1.52672633 L7.01883595,1.35955614 C7.31549194,0.832047939 7.79476072,0.48993549 8.44583468,0.500225887 Z M8.42684173,1.70001476 C8.26825412,1.69756905 8.16339456,1.77242008 8.06478367,1.94776814 C8.03967773,1.99241107 8.01831703,2.03811495 8.00083464,2.07855067 L8.00083464,2.07855067 L7.94879157,2.2035905 L7.94354455,2.20731401 L7.943,3.161 L7.97170661,3.16123746 L7.97170661,7.60991883 L6.77170661,7.60991883 L6.771,3.338 L6.74362358,3.33880359 C6.74284189,3.29064626 6.73014163,3.20282206 6.7002616,3.11094408 L6.66446012,3.01903385 C6.58982025,2.85766739 6.49843292,2.79455071 6.27838133,2.80644008 C6.07001018,2.81769881 5.95642108,2.91444507 5.86877664,3.12702089 C5.79792279,3.29887224 5.77228127,3.48655908 5.77246879,3.58977183 L5.77246879,3.58977183 L5.83613619,11.5252021 L3.41863956,9.33477657 L3.31637296,9.25979571 L3.24805011,9.21651224 C3.06096922,9.10434987 2.89279975,9.06024641 2.78159879,9.0896637 C2.71007735,9.10858411 2.63607367,9.1613084 2.55086305,9.27768211 C2.51020424,9.33320478 2.49638061,9.38319687 2.50075171,9.4501283 C2.51206889,9.62341997 2.64503022,9.87260054 2.86983366,10.1375191 C3.03268834,10.3294345 3.19762053,10.4813781 3.35554956,10.6131022 L3.35554956,10.6131022 L6.68454317,14.0569073 C6.71106575,14.0773808 6.74806086,14.1037158 6.79369091,14.1335929 L6.79369091,14.1335929 L6.95464838,14.2315311 L7.05111031,14.2841211 C7.25978123,14.3933622 7.46253523,14.4670573 7.55685495,14.4854708 L7.55685495,14.4854708 L11.1407985,14.5022108 C11.1503576,14.5013899 11.1627905,14.4997539 11.1779002,14.4971772 L11.1779002,14.4971772 L11.2991076,14.4694224 C11.3491682,14.4557375 11.4083624,14.437284 11.4751158,14.4130563 C11.769383,14.3062543 12.066676,14.1324596 12.3471758,13.8752234 C12.4371203,13.7927386 12.5240597,13.7026333 12.607654,13.6044743 C12.9760464,13.1719172 13.183059,12.6137678 13.1924195,12.030173 L13.1924195,12.030173 L13.3000132,5.32832551 C13.2997939,5.29016685 13.2826117,5.19085946 13.2386527,5.10425262 C13.1843838,4.99733326 13.1129774,4.94771265 12.9379578,4.94108739 C12.6814739,4.93138871 12.534132,5.11189595 12.4756792,5.39480062 L12.4768718,7.52734922 L11.2768718,7.52734922 L11.276,5.688 L11.2462883,5.6883208 L11.2339541,3.32771285 C11.2341,3.2560396 11.2209054,3.18817621 11.1957482,3.12818892 C11.0820579,2.85732094 10.9199288,2.71019133 10.6649031,2.71019133 C10.456829,2.71019133 10.3197487,2.87378067 10.2524297,3.11264939 L10.2530225,7.512783 L9.05302254,7.512783 L9.053,3.288 L9.01554331,3.28724203 L8.98800328,2.29901027 L8.9629175,2.22263368 C8.94515567,2.17417174 8.92167756,2.11937748 8.8924232,2.06330056 L8.8924232,2.06330056 L8.84420197,1.9788544 C8.72758855,1.79219249 8.59915015,1.70280728 8.42684173,1.70001476 Z" /></g>
          </svg>
        </div>
      </button>
      <button
        type="button"
        className="tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action"
        data-lakex-zoom-action="actual"
        title={labels.actualTitle}
        aria-label={labels.actualTitle}
        onClick={() => BoardTransforms.updateZoom(board, 1)}
      >
        <div className="tool-icon__icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">
            <text x="8" y="10.5" textAnchor="middle" fontSize="6.4" fontWeight="650" fill="currentColor" stroke="none">1:1</text>
          </svg>
        </div>
      </button>
      <button
        type="button"
        className="tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action"
        data-lakex-zoom-action="fit"
        title={labels.fitTitle}
        aria-label={labels.fitTitle}
        onClick={() => BoardTransforms.fitViewport(board)}
      >
        <div className="tool-icon__icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 5.5V2.5H5.5M10.5 2.5H13.5V5.5M13.5 10.5V13.5H10.5M5.5 13.5H2.5V10.5" />
            <rect x="5.3" y="5.3" width="5.4" height="5.4" rx="1" strokeWidth="1.1" />
          </svg>
        </div>
      </button>

    </>,
    host,
  );
}
