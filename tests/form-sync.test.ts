import { afterEach, describe, expect, it, vi } from "vitest";
import { createFormSync } from "../src/panel/property/form-sync";

describe("createFormSync", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("按目标保存 pending，不同目标的编辑不会互相覆盖", () => {
        vi.useFakeTimers();
        const writes: Array<{ targetId: string; model: Record<string, unknown> }> = [];
        const sync = createFormSync({
            isDisposed: () => false,
            write: (targetId, model) => writes.push({ targetId, model: { ...model } })
        });

        sync.sync({ name: "A" }, "node-a");
        sync.sync({ name: "B" }, "node-b");
        vi.advanceTimersByTime(300);

        expect(writes).toEqual([
            { targetId: "node-a", model: { name: "A" } },
            { targetId: "node-b", model: { name: "B" } }
        ]);
    });

    it("同一目标多次编辑只写入最后一次", () => {
        vi.useFakeTimers();
        const writes: Array<{ targetId: string; model: Record<string, unknown> }> = [];
        const sync = createFormSync({
            isDisposed: () => false,
            write: (targetId, model) => writes.push({ targetId, model: { ...model } })
        });

        const model = { name: "A" };
        sync.sync(model, "node-a");
        model.name = "A2";
        sync.sync(model, "node-a");
        vi.advanceTimersByTime(300);

        expect(writes).toEqual([{ targetId: "node-a", model: { name: "A2" } }]);
    });

    it("flush 立即写入，cancel 丢弃待写入，dispose 后不再写入", () => {
        const writes: string[] = [];
        const sync = createFormSync({
            isDisposed: () => false,
            write: targetId => writes.push(targetId)
        });

        sync.sync({}, "a");
        sync.flush();
        expect(writes).toEqual(["a"]);

        sync.sync({}, "b");
        sync.cancel();
        sync.flush();
        expect(writes).toEqual(["a"]);

        sync.sync({}, "c");
        sync.dispose();
        sync.flush();
        expect(writes).toEqual(["a"]);
    });

    it("已销毁状态 flush 不写入", () => {
        const writes: string[] = [];
        const sync = createFormSync({
            isDisposed: () => true,
            write: targetId => writes.push(targetId)
        });
        sync.sync({}, "a");
        sync.flush();
        expect(writes).toEqual([]);
    });
});
