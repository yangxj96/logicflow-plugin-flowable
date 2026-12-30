# Changelog

本项目的全部重要变更记录于此文件。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Fixed

- 修复嵌入式子流程包含子节点时无法导出、导入时内部节点与顺序流丢失的问题；现在支持多级嵌套子流程递归导入导出
- 修复导入子流程未恢复 DI 尺寸、无 DI 时内部节点未按容器布局的问题
- 修复属性面板点击已初始化节点/连线时重复写入相同 `form/schemas` 触发无效属性事件的问题
- 修复 `idnex.ts` 文件名笔误、README 对等依赖版本与 `package.json` 不一致、入口注释版本与示例过期的问题
- 修复示例项目 `type-check` 中导入布局代码的索引类型错误

### Added

- 导出前校验子流程结构：子节点存在性与单一归属、循环嵌套、顺序流跨子流程边界、边界事件与宿主跨容器
- 新增 `pnpm run type-check`（检查 `src` 与 `tests`）、CI 工作流，以及发布前格式/类型/测试/构建门禁
- 新增节点注册完整性测试和 `PropertyRule` 表单规则映射测试
- `PropertyRule` 的 `minLength`、`maxLength`、`pattern` 与自定义 `message` 现在会生效于属性面板

### Changed

- 抽取 `src/features/schema/form.ts` 统一节点初始化、属性面板、导入、导出的 Schema 表单默认值构建
- 导入/导出 BPMN 标签映射改由 `NODE_TYPES` 自动派生，保留历史标签别名
- 编辑、删除等属性面板操作移除未使用的 `formRef`，移除未使用的 `nanoid` 开发依赖
- 导出器常量集合提升到模块级，并通过节点/容器索引替代重复扫描
- `engines.node` 调整为 `>=22.12`，与 Vitest 5 工具链要求一致
- 示例页支持默认加载示例流程、示例切换、XML 导出预览/复制/下载、Mock Picker 弹窗、节点连线统计和窄屏纵向布局；导入后按 Mock 选项回填 Picker 展示名称

## [0.1.3] - 2026-12-30

### Added

- 边界事件「附加到」新增 `activity` Picker：默认内置画布活动节点选择器，支持通过 `pickers` 外接覆盖；新增公共 `PickerOption` 类型与 `PickerRequestPayload.options`
- 边界事件导出宿主校验与导入告警，支持 `attachedToRefLabel` 宿主名称回填
- 连线右键“设置为默认流”写回源网关 `default`
- 引入 Vitest + jsdom 回归测试体系与 `pnpm test` 命令

### Changed

- BPMN DI 节点 Bounds 按中心点换算左上角并使用节点实际尺寸；顺序流 waypoint 优先使用 `pointsList` / `startPoint` / `endPoint`
- 导出前校验：无边界的边界事件、事件定义互斥、网关默认流、悬空顺序流、嵌套子流程不再静默输出非法 XML
- 事件定义导入保留原始子元素 XML 往返；`documentation` 子元素优先输出；CDATA 拆分 `]]>`
- 顺序流 `skipExpression` 使用 `flowable:skipExpression` 并完整导入文档字段；网关 `default` 随边 ID 规范化映射
- `flowable:exclusive` 默认值调整为 `true`（与 Flowable 一致）
- `id`、`sourceRef`、`targetRef` 改为只读展示，属性面板活动选择器随图数据刷新
- 流程 `isExecutable` 在流程上下文中归一化为 boolean
- 示例页修复核心样式引入与三栏布局，补充卸载销毁、Picker 取消与 pointer 拖拽

### Fixed

- 修复 BPMN DI 导出坐标偏移与尺寸回退、`isExecutable="false"` 被改写、`cancelActivity="false"` 丢失
- 修复 children 布尔子元素默认错误输出与事件定义往返丢失
- 修复 `dedupeAttrs` 破坏 CDATA/注释/含 `>` 或 `/` 的属性；修复导入悬空边与 `lf.render` 异常污染上下文
- 修复流程 `category`/`documentation`、顺序流 `skipExpression`/`documentation` 导入丢失及无名节点名称污染
- 修复属性面板防抖同步丢编辑、导入/撤销重做后面板旧状态、右键删除绕过 `guards.beforeDelete` 与 DynamicGroup 递归溢出
- 修复节点 `form/schemas` 初始化不一致、子流程尺寸展开不一致、网关名称不显示、连线调整被规则误拒

## [0.1.2] - 2026-08-17

### Fixed

- 修复 BPMN ID 与流程属性同步问题
- 修复导入连线锚点与箭头显示问题

### Changed

- 收敛流程模型类型边界并调整对等依赖版本
- 更新示例配置与使用文档

## [0.1.1] - 2026-08-03

### Fixed

- 修复 DND 组件面板超出容器高度后无法滚动的问题
- 补充插件配置、Picker 事件和 BPMN 导入结果的公共 TypeScript 类型导出
- 移除不存在的 `FlowableDesigner` 全局类型声明

## [0.1.0] - 2026-07-26

### Changed

- 包名正式确定为 `@yangxj96/logicflow-plugin-flowable`
- `fromBpmnXml` 参数类型从 `any` 改为 `LogicFlow`，改善 TypeScript 开发体验
- CSS 导出路径新增语义化 `./style.css`（保留 `./dist/index.css` 兼容）
- `preact` 标记为可选 peerDependency（消费者无需手动安装）
- 发布包精确列出产物文件，排除 sourcemap（包体积 118kB → 33kB）

### Added

- `sideEffects` 字段声明，确保打包工具正确处理 CSS
- `engines` 字段（node >= 18）
- README 添加安装说明、对等依赖表、快速开始代码示例

### Removed

- 移除未使用的 `xml-formatter` devDependency

## [0.0.4] - 2026-07-11

### Added

- BPMN XML 导入功能（`fromBpmnXml`）
- 中间事件（捕获/抛出）、边界事件（定时/消息）节点
- 嵌入式子流程、调用活动节点
- 子流程标准化重构（DynamicGroup 容器支持）

### Fixed

- CI 改用 pnpm 安装依赖
- pnpm v11 `allowBuilds` 配置迁移
- 子流程删除递归问题

## [0.0.1] - 2025-12-22

### Added

- 初始发布：BPMN 2.0 流程建模核心功能
- 用户/服务/脚本/接收任务节点
- 排他/并行/包容网关
- 开始/结束事件
- 序列流（条件/默认）
- 拖拽组件面板（DND Panel）
- 属性编辑面板（Property Panel）
- 右键上下文菜单
- 节点行为校验规则
- BPMN XML 导出（`toBpmnXml`）
- ESM + CJS + .d.ts 构建产物
- GitHub Actions 自动发布（npm provenance）
