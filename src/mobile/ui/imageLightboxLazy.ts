// 261227：图片预览的移动端外观随懒边界加载（入口不再静态带入 features.css）。
import "../featuresStyles";
import { installImagePreviewSave } from "../native/previewSave";

// 261227：图片预览长按「保存到手机」动作随预览懒 chunk 注册（入口不再静态带入）。
installImagePreviewSave();
export { ImageLightbox } from "../../features/editor/ImageLightbox";
