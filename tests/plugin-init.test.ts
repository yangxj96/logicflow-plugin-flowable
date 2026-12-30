import { describe, expect, it, vi } from "vitest";

const { initSpy } = vi.hoisted(() => ({ initSpy: vi.fn() }));

vi.mock("@logicflow/extension", () => {
    class FakeDynamicGroup {
        cascadeDeleteChildren = true;
        constructor() {
            this.init();
        }
        init() {
            initSpy();
        }
        destroy() {}
    }
    return {
        DynamicGroup: FakeDynamicGroup,
        DynamicGroupNodeModel: class {},
        DynamicGroupNode: class {}
    };
});

import FlowablePlugin from "../src/core";

function createLf() {
    const handlers = new Map<string, Set<(...args: any[]) => void>>();
    const lf: any = {
        graphModel: { editConfigModel: {} },
        register: vi.fn(),
        setDefaultEdgeType: vi.fn(),
        on: vi.fn((event: string, fn: (...args: any[]) => void) => {
            if (!handlers.has(event)) handlers.set(event, new Set());
            handlers.get(event)!.add(fn);
        }),
        off: vi.fn((event: string, fn: (...args: any[]) => void) => {
            handlers.get(event)?.delete(fn);
        })
    };
    return lf;
}

describe("FlowablePlugin 初始化", () => {
    it("DynamicGroup 只初始化一次，避免 deleteNode 被重复包装", () => {
        const lf = createLf();
        const plugin = new FlowablePlugin({ lf, options: {} });

        expect(initSpy).toHaveBeenCalledTimes(1);
        plugin.destroy();
    });
});
