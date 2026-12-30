/*
 * logicflow-plugin-flowable v0.1.3
 * Copyright 2025 Yang XJ. All rights reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import FlowablePlugin from "./core";
export type { FlowablePluginOptions } from "./core/types";
import { toBpmnXml } from "./features/export";
import { fromBpmnXml } from "./features/import";
export type { ImportResult } from "./features/import";

export type { PickerType, PickerOption, PickerRequestPayload } from "./features/schema/types";

/**
 * 基于 LogicFlow 的 BPMN 2.0 流程图可视化与建模插件，无缝对接 Flowable 工作流引擎。
 *
 * @example
 * import LogicFlow from '@logicflow/core';
 * import Flowable from '@yangxj96/logicflow-plugin-flowable';
 *
 * const lf = new LogicFlow({
 *     container,
 *     plugins: [Flowable.Plugin],
 *     pluginsOptions: { [Flowable.Plugin.pluginName]: {} }
 * });
 *
 * // 导出 BPMN XML
 * const xml = Flowable.toBpmnXml(lf);
 *
 * // 导入 BPMN XML
 * const result = Flowable.fromBpmnXml(xmlString, lf);
 *
 * @property {object} Plugin - LogicFlow 插件本体
 * @property {function} toBpmnXml - 导出为 Flowable 兼容的 BPMN 2.0 XML
 * @property {function} fromBpmnXml - 从 BPMN XML 导入流程图
 */
const Flowable = {
    Plugin: FlowablePlugin,
    toBpmnXml,
    fromBpmnXml
};

export default Flowable;
