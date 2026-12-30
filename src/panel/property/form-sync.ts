import { type FormModel } from "../../core/domain-types";

/**
 * 防抖持久化控制器
 */
export interface FormSyncController {
    /**
     * 安排一次防抖写入
     * @param model 表单模型
     * @param targetId 发起写入时的目标 ID
     */
    sync(model: FormModel, targetId: string): void;

    /**
     * 立即写入待处理内容
     */
    flush(): void;

    /**
     * 丢弃待处理写入
     */
    cancel(): void;

    /**
     * 释放控制器并丢弃待处理写入
     */
    dispose(): void;
}

/**
 * 创建防抖持久化控制器。
 *
 * 待写入内容按目标 ID 分别保存，避免切换目标后覆盖旧目标的待写入表单；
 * dispose 后不再产生写入，防止销毁后的迟到定时器产生副作用。
 */
export function createFormSync(options: {
    isDisposed: () => boolean;
    write: (targetId: string, model: FormModel) => void;
    delay?: number;
}): FormSyncController {
    const { isDisposed, write, delay = 200 } = options;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Map<string, FormModel>();

    const clearTimer = () => {
        if (!timer) return;
        clearTimeout(timer);
        timer = null;
    };

    const cancel = () => {
        clearTimer();
        pending.clear();
    };

    const flush = () => {
        clearTimer();
        if (isDisposed()) {
            pending.clear();
            return;
        }
        const entries = Array.from(pending.entries());
        pending.clear();
        for (const [targetId, model] of entries) {
            write(targetId, model);
        }
    };

    const sync = (model: FormModel, targetId: string) => {
        if (isDisposed()) return;
        pending.set(targetId, model);
        if (timer) clearTimeout(timer);
        timer = setTimeout(flush, delay);
    };

    return {
        sync,
        flush,
        cancel,
        dispose: cancel
    };
}
