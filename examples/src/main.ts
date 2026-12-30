import { createApp } from "vue";
import App from "./App.vue";

import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
// 示例通过 alias 直接引用插件源码，不会加载 dist/style.css，需要单独引入 LogicFlow 核心样式
import "@logicflow/core/dist/index.css";

createApp(App).use(ElementPlus).mount("#app");
