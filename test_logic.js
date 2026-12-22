'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

// Load <script id="core"> directly from index.html so tests verify the exact shipped demo logic
const htmlPath = path.join(__dirname, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

const coreMatch = html.match(/<script\s+id="core">([\s\S]*?)<\/script>/);
assert.ok(coreMatch && coreMatch[1], 'index.html must contain a non-empty <script id="core"> block');

const sandbox = { globalThis: {} };
sandbox.window = sandbox.globalThis;
vm.createContext(sandbox);
vm.runInContext(coreMatch[1], sandbox);

const Core = sandbox.globalThis.RoboLessonCore;
assert.ok(Core && typeof Core.runPipeline === 'function', 'RoboLessonCore must expose runPipeline');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${passed}. ${name}`);
}

console.log('Running RoboLesson core logic tests...');

test('No external HTTP/HTTPS network calls or CDN URLs in index.html', () => {
  assert.strictEqual(/https?:\/\//i.test(html), false, 'index.html should contain zero external URLs');
  assert.strictEqual(/\bfetch\s*\(/i.test(html), false, 'index.html should not invoke fetch()');
  assert.strictEqual(/XMLHttpRequest/i.test(html), false, 'index.html should not invoke XMLHttpRequest');
});

test('Knowledge base contains >= 6 rich preset robotics topics and >= 10 equipment items', () => {
  const topicKeys = Object.keys(Core.TOPICS_KB);
  const equipKeys = Object.keys(Core.EQUIPMENT_CATALOG);
  assert.ok(topicKeys.length >= 6, `Expected >=6 topics, got ${topicKeys.length}`);
  assert.ok(equipKeys.length >= 10, `Expected >=10 equipment items, got ${equipKeys.length}`);
  ['quadruped_gait', 'lidar_slam', 'ros2_pubsub', 'arm_kinematics', 'sensor_calibration', 'drone_pid'].forEach((k) => {
    assert.ok(Core.TOPICS_KB[k], `Missing required topic ${k}`);
  });
});

test('Pipeline executes all 5 named agent stages in order', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'university',
    topicId: 'lidar_slam',
    durationMinutes: 90,
    classSize: 32,
    studentLevel: 'intermediate',
    equipment: ['sbc_linux', 'lidar_2d', 'wheeled_chassis']
  });
  assert.strictEqual(plan.trace.length, 5);
  assert.deepStrictEqual(
    Array.from(plan.trace, (t) => t.key),
    ['alignment', 'activity', 'safety', 'assessment', 'differentiation']
  );
});

test('Activity timeline sums strictly to durationMinutes across edge durations (40, 45, 60, 75, 90, 120, 180)', () => {
  [40, 45, 60, 75, 90, 120, 180].forEach((dur) => {
    const plan = Core.runPipeline({
      gradeLevel: 'middle',
      topicId: 'quadruped_gait',
      durationMinutes: dur,
      classSize: 28,
      studentLevel: 'intermediate',
      equipment: ['microcontroller', 'quadruped_kit']
    });
    const sum = plan.activity.timeline.reduce((acc, s) => acc + s.minutes, 0);
    assert.strictEqual(sum, dur, `Duration ${dur} yielded timeline sum ${sum}`);
    assert.strictEqual(plan.activity.verifiedSum, dur);
    assert.strictEqual(plan.metrics.timelineExactMatch, true);
  });
});

test('Assessment rubric weights sum strictly to 100 across all grade and risk levels', () => {
  const combos = [
    { gradeLevel: 'primary_upper', equipment: ['microcontroller', 'wheeled_chassis'] },
    { gradeLevel: 'middle', equipment: ['microcontroller', 'quadruped_kit', 'lipo_high_voltage'] },
    { gradeLevel: 'high', equipment: ['simulator_only'] },
    { gradeLevel: 'university', equipment: ['industrial_arm_high_power', 'sbc_linux'] }
  ];
  combos.forEach((c) => {
    const plan = Core.runPipeline(Object.assign({ topicId: 'arm_kinematics', durationMinutes: 90, classSize: 30, studentLevel: 'intermediate' }, c));
    const sum = plan.assessment.rubric.reduce((acc, r) => acc + r.weight, 0);
    assert.strictEqual(sum, 100, `Expected rubric sum 100 for ${c.gradeLevel}, got ${sum}`);
    assert.strictEqual(plan.assessment.weightSum, 100);
    assert.strictEqual(plan.metrics.rubricWeightExactMatch, true);
  });
});

test('SafetyReviewAgent hard-blocks high-voltage LiPo with primary grade', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'primary_upper',
    topicId: 'line_following',
    durationMinutes: 45,
    classSize: 24,
    studentLevel: 'beginner',
    equipment: ['microcontroller', 'wheeled_chassis', 'lipo_high_voltage']
  });
  assert.strictEqual(plan.safety.blocked, true);
  assert.strictEqual(plan.safety.status, 'blocked');
  assert.ok(plan.safety.blocks.some((b) => b.id === 'BLK_HV_PRIMARY'));
});

test('SafetyReviewAgent hard-blocks soldering iron with primary grade', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'primary_upper',
    topicId: 'sensor_calibration',
    durationMinutes: 45,
    classSize: 20,
    studentLevel: 'beginner',
    equipment: ['microcontroller', 'soldering_iron']
  });
  assert.strictEqual(plan.safety.blocked, true);
  assert.ok(plan.safety.blocks.some((b) => b.id === 'BLK_SOLDER_PRIMARY'));
});

test('SafetyReviewAgent hard-blocks industrial high-power arm for primary & middle, allows with HIGH guardrails for university', () => {
  const midPlan = Core.runPipeline({
    gradeLevel: 'middle',
    topicId: 'arm_kinematics',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['industrial_arm_high_power']
  });
  assert.strictEqual(midPlan.safety.blocked, true);
  assert.ok(midPlan.safety.blocks.some((b) => b.id === 'BLK_IND_ARM_K12_LOW'));

  const uniPlan = Core.runPipeline({
    gradeLevel: 'university',
    topicId: 'arm_kinematics',
    durationMinutes: 120,
    classSize: 24,
    studentLevel: 'advanced',
    equipment: ['industrial_arm_high_power', 'sbc_linux']
  });
  assert.strictEqual(uniPlan.safety.blocked, false);
  assert.ok(uniPlan.safety.checklist.some((c) => c.id === 'RSK_IND_ARM_UNI' && c.severity === 'HIGH'));
});

test('SafetyReviewAgent blocks large primary class (>30) flying micro drones simultaneously', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'primary_upper',
    topicId: 'drone_pid',
    durationMinutes: 60,
    classSize: 36,
    studentLevel: 'beginner',
    equipment: ['micro_drone']
  });
  assert.strictEqual(plan.safety.blocked, true);
  assert.ok(plan.safety.blocks.some((b) => b.id === 'BLK_DRONE_LARGE_PRIMARY'));
});

test('applySafeSubstitutions resolves blocked config into a non-blocked safe lesson plan', () => {
  const unsafeInput = {
    gradeLevel: 'primary_upper',
    topicId: 'line_following',
    durationMinutes: 45,
    classSize: 28,
    studentLevel: 'beginner',
    equipment: ['wheeled_chassis', 'lipo_high_voltage', 'soldering_iron']
  };
  const unsafePlan = Core.runPipeline(unsafeInput);
  assert.strictEqual(unsafePlan.safety.blocked, true);

  const safeInput = Core.applySafeSubstitutions(unsafePlan.input, unsafePlan.safety);
  assert.strictEqual(safeInput.equipment.includes('lipo_high_voltage'), false);
  assert.strictEqual(safeInput.equipment.includes('soldering_iron'), false);

  const safePlan = Core.runPipeline(safeInput);
  assert.strictEqual(safePlan.safety.blocked, false);
});

test('Equipment-specific risks trigger distinct checklist entries (LiDAR, Drone, Camera privacy)', () => {
  const lidarPlan = Core.runPipeline({
    gradeLevel: 'high',
    topicId: 'lidar_slam',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['lidar_2d', 'sbc_linux']
  });
  assert.ok(lidarPlan.safety.checklist.some((c) => c.id === 'RSK_LIDAR_OPTIC'));
  assert.ok(!lidarPlan.safety.checklist.some((c) => c.id === 'RSK_DRONE_FLY'));

  const visionPlan = Core.runPipeline({
    gradeLevel: 'high',
    topicId: 'vision_grasping',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['camera_depth', 'robot_arm']
  });
  assert.ok(visionPlan.safety.checklist.some((c) => c.id === 'RSK_CAMERA_PRIVACY'));
  assert.ok(visionPlan.safety.checklist.some((c) => c.id === 'RSK_ARM_PINCH'));
});

test('Different topics produce materially different plans (objectives, concepts, hands-on, exit tickets, slides)', () => {
  const quadPlan = Core.runPipeline({
    gradeLevel: 'middle',
    topicId: 'quadruped_gait',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['quadruped_kit', 'imu_encoder']
  });
  const rosPlan = Core.runPipeline({
    gradeLevel: 'middle',
    topicId: 'ros2_pubsub',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['sbc_linux', 'simulator_only']
  });
  assert.notStrictEqual(quadPlan.topic.title, rosPlan.topic.title);
  assert.notStrictEqual(quadPlan.alignment.objectives[0].statement, rosPlan.alignment.objectives[0].statement);
  assert.notStrictEqual(quadPlan.assessment.exitTickets[0].question, rosPlan.assessment.exitTickets[0].question);
  assert.notStrictEqual(quadPlan.differentiation.slideOutline[3].bullets[0], rosPlan.differentiation.slideOutline[3].bullets[0]);
});

test('Hardware vs simulator-only produces distinct hands-on steps and safety checklist', () => {
  const hwPlan = Core.runPipeline({
    gradeLevel: 'university',
    topicId: 'lidar_slam',
    durationMinutes: 90,
    classSize: 20,
    studentLevel: 'intermediate',
    equipment: ['sbc_linux', 'lidar_2d', 'wheeled_chassis']
  });
  const simPlan = Core.runPipeline({
    gradeLevel: 'university',
    topicId: 'lidar_slam',
    durationMinutes: 90,
    classSize: 20,
    studentLevel: 'intermediate',
    equipment: ['simulator_only']
  });
  const hwLab = hwPlan.activity.timeline.find((t) => t.key === 'guided_lab').studentAction;
  const simLab = simPlan.activity.timeline.find((t) => t.key === 'guided_lab').studentAction;
  assert.notStrictEqual(hwLab, simLab);
  assert.ok(simLab.includes('Gazebo') || simLab.includes('仿真'));
});

test('Free-text custom topic dynamically extracts domain and produces tailored non-placeholder plan', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'high',
    topicId: 'line_following',
    customTopic: '水下机器人浮力控制与推进器调试',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['microcontroller', 'imu_encoder']
  });
  assert.strictEqual(plan.topic.isCustom, true);
  assert.strictEqual(plan.topic.title, '水下机器人浮力控制与推进器调试');
  assert.strictEqual(plan.topic.domain, '动力学建模与闭环控制');
  assert.ok(plan.alignment.objectives[0].statement.includes('水下机器人浮力控制与推进器调试'));
  assert.ok(plan.differentiation.slideOutline[0].title.includes('水下机器人浮力控制与推进器调试'));
});

test('Slide outline always contains exactly 10 structured slides', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'high',
    topicId: 'vision_grasping',
    durationMinutes: 60,
    classSize: 30,
    studentLevel: 'intermediate',
    equipment: ['camera_depth', 'robot_arm']
  });
  assert.strictEqual(plan.differentiation.slideOutline.length, 10);
  plan.differentiation.slideOutline.forEach((s, i) => {
    assert.strictEqual(s.slideNo, i + 1);
    assert.ok(s.title.length > 0);
    assert.ok(Array.isArray(s.bullets) && s.bullets.length >= 2);
  });
});

test('Class size scales group counts, equipment quantities, and triggers large-class rotation rule', () => {
  const smallPlan = Core.runPipeline({
    gradeLevel: 'high',
    topicId: 'ros2_pubsub',
    durationMinutes: 60,
    classSize: 15,
    studentLevel: 'intermediate',
    equipment: ['sbc_linux']
  });
  const largePlan = Core.runPipeline({
    gradeLevel: 'high',
    topicId: 'ros2_pubsub',
    durationMinutes: 60,
    classSize: 45,
    studentLevel: 'intermediate',
    equipment: ['sbc_linux']
  });
  assert.ok(largePlan.activity.groupCount > smallPlan.activity.groupCount);
  assert.ok(largePlan.activity.materialsList[0].totalNeeded > smallPlan.activity.materialsList[0].totalNeeded);
  assert.ok(largePlan.safety.checklist.some((c) => c.id === 'RSK_LARGE_CLASS'));
  assert.ok(!smallPlan.safety.checklist.some((c) => c.id === 'RSK_LARGE_CLASS'));
});

test('Bloom cognitive levels and curriculum standards adapt between primary and university', () => {
  const pri = Core.runPipeline({
    gradeLevel: 'primary_upper',
    topicId: 'line_following',
    durationMinutes: 45,
    classSize: 28,
    studentLevel: 'beginner',
    equipment: ['microcontroller', 'wheeled_chassis']
  });
  const uni = Core.runPipeline({
    gradeLevel: 'university',
    topicId: 'line_following',
    durationMinutes: 120,
    classSize: 28,
    studentLevel: 'advanced',
    equipment: ['microcontroller', 'wheeled_chassis']
  });
  assert.notStrictEqual(pri.alignment.curriculumStandard, uni.alignment.curriculumStandard);
  assert.ok(pri.alignment.bloomCoverage.includes('理解 Understand'));
  assert.ok(uni.alignment.bloomCoverage.includes('评价 Evaluate'));
});

test('Markdown and printable HTML exports contain all required sections and honest estimate label', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'university',
    topicId: 'sensor_calibration',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['imu_encoder', 'camera_depth', 'microcontroller']
  });
  const md = Core.formatMarkdownExport(plan);
  assert.ok(md.includes('课程对齐与 Bloom 学习目标'));
  assert.ok(md.includes('分钟级教学时间轴'));
  assert.ok(md.includes('实验安全审查与课前检查表'));
  assert.ok(md.includes('评分量规（总权重 100%）'));
  assert.ok(md.includes('10页教学课件大纲'));
  assert.ok(md.includes('估算值'));

  const printable = Core.formatPrintableHTML(plan);
  assert.ok(printable.startsWith('<!DOCTYPE html>'));
  assert.ok(printable.includes('可打印课前安全检查表'));
  assert.ok(printable.includes('权重总计 100%'));
});

test('Metrics panel values are valid and explicitly flag prep-time saved as an estimate', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'middle',
    topicId: 'drone_pid',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['micro_drone', 'imu_encoder']
  });
  assert.strictEqual(plan.metrics.isEstimate, true);
  assert.ok(plan.metrics.estimateDisclosure.includes('估算值'));
  assert.ok(plan.metrics.prepTimeSavedEstimateMin >= 25);
  assert.ok(plan.metrics.safetyCoverageCount >= 2);
});

test('Optional LLM adapter payload builder defaults to disabled and never performs network calls', () => {
  const plan = Core.runPipeline({
    gradeLevel: 'high',
    topicId: 'arm_kinematics',
    durationMinutes: 90,
    classSize: 24,
    studentLevel: 'intermediate',
    equipment: ['robot_arm']
  });
  const payload = Core.buildOptionalLLMPayload(plan);
  assert.strictEqual(payload.enabled, false);
  assert.strictEqual(payload.networkCallPerformed, false);
  assert.strictEqual(Array.isArray(payload.messages), true);
});

console.log(`\nAll ${passed} RoboLesson tests passed!`);
