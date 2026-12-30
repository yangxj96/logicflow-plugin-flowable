export interface SampleFlow {
    key: string;
    label: string;
    xml: string;
}

export const SAMPLE_FLOWS: SampleFlow[] = [
    {
        key: "leave",
        label: "请假流程",
        xml: `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:flowable="http://flowable.org/bpmn" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" targetNamespace="http://example.com/leave">
    <process id="process-leave-demo" name="请假流程演示" isExecutable="true">
        <startEvent id="start-1" name="发起申请" />
        <userTask id="task-1" name="填写请假单" flowable:assignee="zhangsan" flowable:formKey="leave-form" />
        <userTask id="task-2" name="部门审批" flowable:candidateGroups="dept-manager" />
        <exclusiveGateway id="gw-1" name="审批通过？" default="flow-reject" />
        <endEvent id="end-ok" name="流程通过" />
        <endEvent id="end-no" name="已驳回" />
        <sequenceFlow id="flow-1" sourceRef="start-1" targetRef="task-1" />
        <sequenceFlow id="flow-2" sourceRef="task-1" targetRef="task-2" />
        <sequenceFlow id="flow-3" sourceRef="task-2" targetRef="gw-1" />
        <sequenceFlow id="flow-approve" name="通过" sourceRef="gw-1" targetRef="end-ok">
            <conditionExpression xsi:type="tFormalExpression"><![CDATA[\${approved == true}]]></conditionExpression>
        </sequenceFlow>
        <sequenceFlow id="flow-reject" name="驳回" sourceRef="gw-1" targetRef="end-no" />
    </process>
    <bpmndi:BPMNDiagram>
        <bpmndi:BPMNPlane bpmnElement="process-leave-demo">
            <bpmndi:BPMNShape id="shape-start-1" bpmnElement="start-1"><dc:Bounds x="80" y="100" width="52" height="52" /></bpmndi:BPMNShape>
            <bpmndi:BPMNShape id="shape-task-1" bpmnElement="task-1"><dc:Bounds x="200" y="90" width="120" height="70" /></bpmndi:BPMNShape>
            <bpmndi:BPMNShape id="shape-task-2" bpmnElement="task-2"><dc:Bounds x="380" y="90" width="120" height="70" /></bpmndi:BPMNShape>
            <bpmndi:BPMNShape id="shape-gw-1" bpmnElement="gw-1"><dc:Bounds x="560" y="100" width="48" height="48" /></bpmndi:BPMNShape>
            <bpmndi:BPMNShape id="shape-end-ok" bpmnElement="end-ok"><dc:Bounds x="680" y="100" width="52" height="52" /></bpmndi:BPMNShape>
            <bpmndi:BPMNShape id="shape-end-no" bpmnElement="end-no"><dc:Bounds x="560" y="240" width="52" height="52" /></bpmndi:BPMNShape>
            <bpmndi:BPMNEdge id="edge-flow-1" bpmnElement="flow-1">
                <di:waypoint x="132" y="126" />
                <di:waypoint x="200" y="125" />
            </bpmndi:BPMNEdge>
            <bpmndi:BPMNEdge id="edge-flow-2" bpmnElement="flow-2">
                <di:waypoint x="320" y="125" />
                <di:waypoint x="380" y="125" />
            </bpmndi:BPMNEdge>
            <bpmndi:BPMNEdge id="edge-flow-3" bpmnElement="flow-3">
                <di:waypoint x="500" y="125" />
                <di:waypoint x="560" y="124" />
            </bpmndi:BPMNEdge>
            <bpmndi:BPMNEdge id="edge-flow-approve" bpmnElement="flow-approve">
                <di:waypoint x="608" y="124" />
                <di:waypoint x="680" y="126" />
            </bpmndi:BPMNEdge>
            <bpmndi:BPMNEdge id="edge-flow-reject" bpmnElement="flow-reject">
                <di:waypoint x="584" y="148" />
                <di:waypoint x="586" y="240" />
            </bpmndi:BPMNEdge>
        </bpmndi:BPMNPlane>
    </bpmndi:BPMNDiagram>
</definitions>`
    },
    {
        key: "subprocess",
        label: "嵌套子流程",
        xml: `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:flowable="http://flowable.org/bpmn" targetNamespace="http://flowable.org/process">
    <process id="process-subprocess-demo" name="嵌套子流程演示" isExecutable="true">
        <startEvent id="outer-start" name="开始" />
        <subProcess id="sub-1" name="材料审核子流程" flowable:async="true">
            <startEvent id="inner-start" name="子流程开始" />
            <userTask id="inner-task" name="专员审核" flowable:assignee="auditor" />
            <endEvent id="inner-end" name="子流程结束" />
            <sequenceFlow id="inner-flow-1" sourceRef="inner-start" targetRef="inner-task" />
            <sequenceFlow id="inner-flow-2" sourceRef="inner-task" targetRef="inner-end" />
        </subProcess>
        <endEvent id="outer-end" name="结束" />
        <sequenceFlow id="outer-flow-1" sourceRef="outer-start" targetRef="sub-1" />
        <sequenceFlow id="outer-flow-2" sourceRef="sub-1" targetRef="outer-end" />
    </process>
</definitions>`
    }
];
