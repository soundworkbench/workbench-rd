// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  IpdIssueListResponse,
  IpdIssueRecord,
  IpdTaskListResponse,
  IpdTaskRecord,
  IpdTimesheetListResponse,
  IpdTimesheetRecord,
  IpdTimesheetSummaryResponse,
} from '../src/shared/ipd-ops/index';
import {
  TasksWbsView,
  TimesheetView,
  UnifiedIssuesView,
} from '../src/client/ipd-ops/index';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

function setNativeValue(
  element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string,
) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

function makeMultiProjectTaskList(): IpdTaskListResponse {
  const p1: IpdTaskRecord = {
    id: 1,
    taskCode: 'TSK-2026-001',
    parentTaskId: null,
    projectId: 'PRJ-DEMO5104',
    phase: 'DVT',
    title: 'DEMO5104 DVT 整机验证',
    taskType: 'dev',
    priority: 'P0',
    status: 'in_progress',
    ownerRole: 'PDT经理',
    assigneeName: 'PDT经理',
    plannedStart: '2026-12-01',
    plannedEnd: '2026-12-20',
    actualEnd: null,
    lockVersion: 2,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  };
  const c1: IpdTaskRecord = {
    id: 2,
    taskCode: 'TSK-2026-002',
    parentTaskId: 1,
    projectId: 'PRJ-DEMO5104',
    phase: 'DVT',
    title: '主板电源纹波复测',
    taskType: 'milestone_sub',
    priority: 'P1',
    status: 'done',
    ownerRole: '硬件工程师',
    assigneeName: '硬件工程师',
    plannedStart: '2026-12-02',
    plannedEnd: '2026-12-09',
    actualEnd: '2026-12-08',
    lockVersion: 1,
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
  };
  const p2: IpdTaskRecord = {
    id: 3,
    taskCode: 'TSK-2026-003',
    parentTaskId: null,
    projectId: 'PRJ-DEMO5106',
    phase: 'EVT',
    title: 'DEMO5106 阵列校准联调',
    taskType: 'dev',
    priority: 'P1',
    status: 'todo',
    ownerRole: '软件工程师',
    assigneeName: '软件工程师',
    plannedStart: '2026-12-05',
    plannedEnd: '2026-12-25',
    actualEnd: null,
    lockVersion: 1,
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
  };
  return {
    total: 3,
    summary: { total: 3, todo: 1, inProgress: 1, blocked: 0, done: 1, cancelled: 0 },
    flat: [p1, c1, p2],
    tree: [
      {
        ...p1,
        depth: 0,
        rollupHint: null,
        children: [{ ...c1, depth: 1, children: [], rollupHint: null }],
      },
      { ...p2, depth: 0, rollupHint: null, children: [] },
    ],
  };
}

function makeIssueList(): IpdIssueListResponse {
  const items: IpdIssueRecord[] = [
    {
      id: 10,
      issueCode: 'ISS-2026-001',
      sourceType: 'hardware_dvt',
      severity: 'S0',
      projectId: 'PRJ-DEMO5104',
      productCode: '7001001369',
      title: '低温启动时钟晶振不起振',
      reproSteps: '-20°C 静置后上电复现',
      rootCause: '负载电容匹配偏大',
      status: 'triaged',
      ownerName: '硬件工程师',
      linkedEcrNo: null,
      lockVersion: 1,
      createdAt: '2026-12-09T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
    {
      id: 11,
      issueCode: 'ISS-2026-002',
      sourceType: 'customer_complaint',
      severity: 'S1',
      projectId: 'PRJ-DEMO5106',
      productCode: '7001009034',
      title: '现场测量成像热点刷新延迟',
      reproSteps: '高帧率模式连续运行 30 分钟',
      rootCause: '',
      status: 'open',
      ownerName: '软件工程师',
      linkedEcrNo: null,
      lockVersion: 1,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  ];
  return {
    total: 2,
    openCount: 2,
    criticalOpenCount: 2,
    countsBySource: {
      hardware_dvt: 1,
      software_bug: 0,
      customer_complaint: 1,
      risk: 0,
    },
    countsBySeverity: { S0: 1, S1: 1, S2: 0, S3: 0 },
    items,
  };
}

function makeTimesheetFixtures(): {
  list: IpdTimesheetListResponse;
  summary: IpdTimesheetSummaryResponse;
} {
  const ownRow: IpdTimesheetRecord = {
    id: 101,
    entryDate: '2026-12-10',
    projectId: 'PRJ-DEMO5104',
    projectName: 'DEMO5104 检测仪平台',
    department: '硬件研发部',
    workType: 'design',
    category: 'normal',
    hours: 8,
    onsiteType: 'none',
    transitHours: 0,
    onsiteAllowanceEligible: false,
    totalHours: 8,
    summary: '完成主板原理图核验与 BOM 梳理',
    submittedByUserId: 'user-hw-01',
    lockVersion: 1,
    createdAt: '2026-12-10T01:00:00.000Z',
    updatedAt: '2026-12-10T01:00:00.000Z',
  };
  const otherRow: IpdTimesheetRecord = {
    ...ownRow,
    id: 102,
    department: '软件研发部',
    workType: 'coding',
    summary: '固件通信协议调试',
    submittedByUserId: 'user-sw-02',
  };
  return {
    list: {
      total: 2,
      totalHours: 16,
      workHours: 16,
      transitHours: 0,
      onsiteEligibleCount: 0,
      items: [ownRow, otherRow],
    },
    summary: {
      period: 'week',
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      totalHours: 16,
      workHours: 16,
      transitHours: 0,
      onsiteEligibleCount: 0,
      onsiteEligibleDays: 0,
      byProject: [
        {
          projectId: 'PRJ-DEMO5104',
          projectName: 'DEMO5104 检测仪平台',
          totalHours: 16,
          workHours: 16,
          transitHours: 0,
          onsiteDays: 0,
          allowanceEligibleDays: 0,
          entryCount: 2,
        },
      ],
      byDepartment: [],
    },
  };
}

function assertNoThickColoredBorderLeft(el: HTMLElement): void {
  const all = [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))];
  for (const node of all) {
    const styleAttr = node.getAttribute('style') ?? '';
    expect(styleAttr).not.toMatch(/border-left\s*:\s*[2-9]\d*px/i);
    expect(node.style.borderLeftWidth).not.toMatch(/^[2-9]\d*px$/i);
  }
}

describe('TasksWbsView', () => {
  it('announces expansion with the project name and opens an exact task from a document link', () => {
    const data = makeMultiProjectTaskList();
    const child = data.flat[1]!;
    const longTitle = 'QA-ANTIALIASING-CALIBRATION-REFERENCE-VALIDATION-TEST';
    data.tree[0]!.title = longTitle;
    const projects = [{ projectId: data.tree[0]!.projectId, projectName: '核验研发项目' }];
    act(() => root.render(<TasksWbsView initialData={data} projectOptions={projects} />));
    const expand = container.querySelector<HTMLButtonElement>('[data-task-toggle]')!;
    expect(expand.getAttribute('aria-expanded')).toBe('true');
    expect(expand.getAttribute('aria-label')).toContain('核验研发项目');
    const title = container.querySelector<HTMLElement>(`[title="${longTitle}"]`)!;
    expect(title.style.webkitLineClamp).toBe('2');
    expect(title.style.overflowWrap).toBe('anywhere');
    act(() => expand.click());
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector(`[data-task-row="${child.taskCode}"]`)).toBeNull();
    act(() => root.render(<TasksWbsView initialData={data} projectOptions={projects} initialTaskCode={child.taskCode} />));
    const drawer = container.querySelector('[data-ipd-ops-drawer="task"]')!;
    expect(drawer.textContent).toContain(child.taskCode);
  });

  it('[P1-7 & P2-11] subtasks inherit parent projectId, drawer filters parent picker & renders 409 errors inside drawer', async () => {
    const onCreateTask = vi.fn(async (input: any): Promise<IpdTaskRecord> => ({
      id: 4,
      taskCode: 'TSK-2026-004',
      parentTaskId: input.parentTaskId ?? null,
      projectId: input.projectId,
      phase: input.phase ?? 'EVT',
      title: input.title,
      taskType: input.taskType ?? 'dev',
      priority: input.priority ?? 'P1',
      status: 'todo',
      ownerRole: input.ownerRole ?? '测试负责人',
      assigneeName: input.ownerRole ?? '测试负责人',
      plannedStart: null,
      plannedEnd: null,
      actualEnd: null,
      lockVersion: 1,
      createdAt: '2026-12-10T02:00:00.000Z',
      updatedAt: '2026-12-10T02:00:00.000Z',
    }));
    const onUpdateTask = vi.fn(async () => {
      const err: any = new Error('任务版本已冲突');
      err.code = 'VERSION_CONFLICT';
      err.status = 409;
      throw err;
    });

    act(() => {
      root.render(
        <TasksWbsView
          initialData={makeMultiProjectTaskList()}
          onCreateTask={onCreateTask}
          onUpdateTask={onUpdateTask}
        />,
      );
    });

    assertNoThickColoredBorderLeft(container);

    // Click "+ 子任务" on TSK-2026-003 (PRJ-DEMO5106) -> MUST inherit PRJ-DEMO5106, not PRJ-DEMO5104!
    const addSubBtn = container.querySelector<HTMLButtonElement>('[data-add-subtask="TSK-2026-003"]')!;
    act(() => {
      addSubBtn.click();
    });
    expect(
      container.querySelector('[data-inherited-project="PRJ-DEMO5106"]'),
    ).not.toBeNull();

    const titleInput = container.querySelector<HTMLInputElement>('input[aria-label="新任务标题"]')!;
    act(() => {
      setNativeValue(titleInput, '测量阵列校准脚本开发');
    });
    const inlineForm = container.querySelector<HTMLFormElement>('[data-ipd-ops-inline-create="task"]')!;
    await act(async () => {
      inlineForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onCreateTask).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'PRJ-DEMO5106',
        parentTaskId: 3,
        title: '测量阵列校准脚本开发',
      }),
    );

    // Edit drawer for TSK-2026-001: parent select MUST exclude descendant TSK-2026-002 and cross-project TSK-2026-003!
    const editBtn = container.querySelector<HTMLButtonElement>('[data-edit-task="TSK-2026-001"]')!;
    act(() => {
      editBtn.click();
    });
    const drawer = container.querySelector('[data-ipd-ops-drawer="task"]')!;
    const parentSelect = drawer.querySelector<HTMLSelectElement>('select[aria-label="编辑父任务"]')!;
    const optionValues = Array.from(parentSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(['']);

    // Submitting conflict renders error visibly INSIDE the drawer with reload action
    const editForm = drawer.querySelector<HTMLFormElement>('form')!;
    await act(async () => {
      editForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(drawer.querySelector('[data-drawer-error="task"]')?.textContent).toContain('任务版本已冲突');
    expect(drawer.querySelector('[data-action="reload-latest-task"]')).not.toBeNull();
  });
});

describe('UnifiedIssuesView', () => {
  it('facets by source & severity, recomputes severity counts on update, and escalates to ECR', async () => {
    const onUpdateIssue = vi.fn(async (_id: number, input: any): Promise<IpdIssueRecord> => ({
      ...makeIssueList().items[0]!,
      severity: input.severity ?? 'S2',
      lockVersion: input.lockVersion + 1,
    }));
    const onEscalateToEcr = vi.fn(async (id: number) => {
      const updated: IpdIssueRecord = {
        ...makeIssueList().items[0]!,
        id,
        severity: 'S2',
        status: 'fixing',
        linkedEcrNo: 'ECR-2026-099',
        lockVersion: 3,
      };
      return {
        ok: true as const,
        issue: updated,
        ecrNo: 'ECR-2026-099',
        escalation: {
          issueId: id,
          issueCode: updated.issueCode,
          eligible: false,
          alreadyLinked: true,
          linkedEcrNo: 'ECR-2026-099',
          reason: '已关联',
          suggestedEcrPayload: {
            title: updated.title,
            reasonType: '品质整改' as const,
            productCode: updated.productCode,
            evalNote: '',
            sourceIssueCode: updated.issueCode,
          },
        },
      };
    });

    act(() => {
      root.render(
        <UnifiedIssuesView
          initialData={makeIssueList()}
          onUpdateIssue={onUpdateIssue}
          onEscalateToEcr={onEscalateToEcr}
        />,
      );
    });

    assertNoThickColoredBorderLeft(container);

    // Open detail drawer for ISS-2026-001 (S0) and change severity to S2 -> countsBySeverity updates (P2-12)
    const hwRow = container.querySelector<HTMLTableRowElement>('[data-issue-row="ISS-2026-001"]')!;
    act(() => {
      hwRow.click();
    });
    const drawer = container.querySelector('[data-ipd-ops-drawer="issue-detail"]')!;
    const sevSel = drawer.querySelector<HTMLSelectElement>('select[aria-label="详情严重等级"]')!;
    act(() => {
      setNativeValue(sevSel, 'S2');
    });
    const saveBtn = drawer.querySelector<HTMLButtonElement>('[data-action="save-issue-detail"]')!;
    await act(async () => {
      saveBtn.click();
    });
    const filterSev = container.querySelector<HTMLSelectElement>('select[aria-label="按严重等级筛选"]')!;
    expect(filterSev.textContent).toContain('S0 致命 (0)');
    expect(filterSev.textContent).toContain('S2 一般 (1)');

    // Escalate to ECR passes current lockVersion (2)
    const ecrBtn = drawer.querySelector<HTMLButtonElement>('[data-action="escalate-ecr"]')!;
    await act(async () => {
      ecrBtn.click();
    });
    expect(onEscalateToEcr).toHaveBeenCalledWith(10, { lockVersion: 2 });
    expect(drawer.textContent).toContain('ECR-2026-099');
  });
});

describe('TimesheetView', () => {
  it('fails closed on delete when currentUserId is absent, requires confirmation on delete, and logs onsite travel', async () => {
    const fixtures = makeTimesheetFixtures();
    const onDeleteTimesheet = vi.fn(async (id: number) => ({ deletedId: id }));
    const onCreateTimesheet = vi.fn(async (input: any): Promise<IpdTimesheetRecord> => ({
      id: 103,
      entryDate: input.entryDate,
      projectId: input.projectId,
      projectName: input.projectName,
      department: input.department,
      workType: input.workType,
      category: input.category,
      hours: input.hours,
      onsiteType: input.onsiteType,
      transitHours: input.transitHours ?? 0,
      onsiteAllowanceEligible: Boolean(input.onsiteAllowanceEligible),
      totalHours: input.hours + (input.transitHours ?? 0),
      summary: input.summary,
      submittedByUserId: 'user-hw-01',
      lockVersion: 1,
      createdAt: '2026-12-10T03:00:00.000Z',
      updatedAt: '2026-12-10T03:00:00.000Z',
    }));

    // Without currentUserId -> fail-closed: ZERO delete buttons shown (P2-10)
    act(() => {
      root.render(
        <TimesheetView initialList={fixtures.list} initialSummary={fixtures.summary} />,
      );
    });
    expect(container.querySelector('[data-delete-timesheet]')).toBeNull();

    // With currentUserId -> own row 101 has delete button requiring 2-click confirmation
    act(() => {
      root.render(
        <TimesheetView
          currentUserId="user-hw-01"
          projectOptions={[{ projectId: 'PRJ-DEMO5104', projectName: 'DEMO5104 检测仪平台' }]}
          defaultDepartment="硬件研发部"
          initialList={fixtures.list}
          initialSummary={fixtures.summary}
          onCreateTimesheet={onCreateTimesheet}
          onDeleteTimesheet={onDeleteTimesheet}
        />,
      );
    });
    assertNoThickColoredBorderLeft(container);
    expect(container.querySelector('[data-delete-timesheet="102"]')).toBeNull();

    const delBtn = container.querySelector<HTMLButtonElement>('[data-delete-timesheet="101"]')!;
    act(() => {
      delBtn.click();
    });
    expect(onDeleteTimesheet).not.toHaveBeenCalled();
    const confirmBtn = container.querySelector<HTMLButtonElement>(
      '[data-confirm-delete-timesheet="101"]',
    )!;
    await act(async () => {
      confirmBtn.click();
    });
    expect(onDeleteTimesheet).toHaveBeenCalledWith(101);

    // Log domestic onsite + 2h transit
    const onsiteSel = container.querySelector<HTMLSelectElement>('select[aria-label="驻场出差类型"]')!;
    const transitInput = container.querySelector<HTMLInputElement>('input[aria-label="在途时长"]')!;
    const summaryInput = container.querySelector<HTMLInputElement>('input[aria-label="工作内容摘要"]')!;
    act(() => {
      setNativeValue(onsiteSel, 'domestic');
      setNativeValue(transitInput, '2');
      setNativeValue(summaryInput, '客户现场驻场联调与校准');
    });
    expect(container.querySelector('[data-computed-total-hours="true"]')?.textContent).toContain(
      '10 h',
    );
    const form = container.querySelector<HTMLFormElement>('[data-ipd-ops-form="timesheet-logger"]')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onCreateTimesheet).toHaveBeenCalledWith(
      expect.objectContaining({
        hours: 8,
        transitHours: 2,
        onsiteType: 'domestic',
        onsiteAllowanceEligible: true,
      }),
    );
  });
});

describe('IPD Ops Visual Red Line, Hardcode & Terminology Guardrails', () => {
  const pluginSrcRoot = path.resolve(__dirname, '../src');
  const ipdOpsDirs = [
    path.join(pluginSrcRoot, 'shared/ipd-ops'),
    path.join(pluginSrcRoot, 'server/ipd-ops'),
    path.join(pluginSrcRoot, 'client/ipd-ops'),
  ];

  function listTsFiles(dir: string): string[] {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
      .map((f) => path.join(dir, f));
  }

  it('contains zero thick border-left stripes, zero Ant Design imports, zero PRJ-IPD-001 literals, and zero forbidden terms', () => {
    const forbiddenTerm = '\u95e8\u7981';

    for (const dir of ipdOpsDirs) {
      for (const file of listTsFiles(dir)) {
        const content = fs.readFileSync(file, 'utf8');
        expect(content, `${file} must not contain forbidden term`).not.toContain(forbiddenTerm);
        expect(content, `${file} must not import antd`).not.toMatch(/from\s+['"]antd['"]/);
        expect(content, `${file} must not hardcode PRJ-IPD-001`).not.toContain('PRJ-IPD-001');
        expect(content, `${file} must not use thick border-left`).not.toMatch(
          /border-?left\s*[:=]\s*['"`]?\s*[2-9]\d*px/i,
        );
        expect(content.split(/\r?\n/).length, `${file} must be < 800 lines`).toBeLessThan(800);
      }
    }
  });
});
