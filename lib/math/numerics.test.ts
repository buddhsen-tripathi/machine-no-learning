// Keep one test entry point: Bun 1.2.14 registers node:test cases only in the first file.
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { activationFunctions, softmax } from "./activation";
import { assignClusters, kMeansStep } from "./clustering";
import { generateContourData, lossSurfaces, runGradientDescent } from "./gradient";
import { binaryCrossEntropy, binaryCrossEntropyDerivative, lossFunctions } from "./loss";
import { linearRegression, predict } from "./regression";

function difference(fn: (x: number) => number, x: number) {
  const h = 1e-5;
  return (fn(x + h) - fn(x - h)) / (2 * h);
}

for (const { name, fn, derivative } of activationFunctions) {
  test(`${name}: derivative matches a central difference away from zero`, () => {
    for (const x of [-1.25, 0.75]) {
      assert.ok(Math.abs(derivative(x) - difference(fn, x)) < 1e-7);
    }
  });
}

test("softmax normalizes large logits without overflowing", () => {
  const [a, b, c] = softmax([1000, 1000, 999]);
  assert.equal(a, b);
  assert.ok(Math.abs(a / c - Math.E) < 1e-12);
  assert.ok(Math.abs(a + b + c - 1) < 1e-12);
});

for (const { name, fn, derivative } of lossFunctions) {
  test(`${name}: zero loss at the target and correct slopes on both sides`, () => {
    const target = 2;
    assert.equal(fn(target, target), 0);
    for (const prediction of [0, 1.75, 2.25, 4]) {
      const slope = difference((x) => fn(x, target), prediction);
      assert.ok(Math.abs(derivative(prediction, target) - slope) < 1e-7);
    }
  });
}

test("binary cross entropy is finite at the boundaries and sensitive to the label", () => {
  for (const label of [0, 1]) {
    assert.equal(binaryCrossEntropy(0.5, label), Math.LN2);
    assert.equal(binaryCrossEntropyDerivative(0.5, label), label === 1 ? -2 : 2);
    for (const p of [0, 1]) {
      assert.ok(Number.isFinite(binaryCrossEntropy(p, label)));
      assert.ok(Number.isFinite(binaryCrossEntropyDerivative(p, label)));
    }
  }
});

for (const { name, fn, gradient } of Object.values(lossSurfaces)) {
  test(`${name}: both gradient components match the local slopes`, () => {
    const x = 0.75;
    const y = -0.5;
    const [dx, dy] = gradient(x, y);
    assert.ok(Math.abs(dx - difference((t) => fn(t, y), x)) < 1e-6);
    assert.ok(Math.abs(dy - difference((t) => fn(x, t), y)) < 1e-6);
  });
}

test("descent records the stationary point exactly once", () => {
  const { fn, gradient } = lossSurfaces.quadratic;
  const path = runGradientDescent(2, -3, fn, gradient, 0.5, 10);

  assert.deepEqual(path, [
    { x: 2, y: -3, loss: 13, gradX: 4, gradY: -6 },
    { x: 0, y: 0, loss: 0, gradX: 0, gradY: 0 },
  ]);
  assert.equal(runGradientDescent(2, -3, fn, gradient, 0.1, 2).length, 2);
});

test("contour rows follow the y axis and include both endpoints", () => {
  const grid = generateContourData((x, y) => x + 10 * y, [-1, 1], [1, 5], 2);

  assert.deepEqual(grid.x, [-1, 0, 1]);
  assert.deepEqual(grid.y, [1, 3, 5]);
  assert.deepEqual(grid.z, [
    [9, 10, 11],
    [29, 30, 31],
    [49, 50, 51],
  ]);
});

test("the fitted line reports residual error and explained variance separately", () => {
  // Residuals are -0.5, 1, -0.5 and the total sum of squares is 2.
  const fit = linearRegression([
    { x: 0, y: 1 },
    { x: 1, y: 3 },
    { x: 2, y: 2 },
  ]);

  assert.deepEqual(fit, { slope: 0.5, intercept: 1.5, mse: 0.5, rSquared: 0.25 });
  assert.equal(predict(3, fit.slope, fit.intercept), 3);
});

test("repeated x coordinates fall back to the mean of the observations", () => {
  const { slope, intercept } = linearRegression([
    { x: 2, y: -3 },
    { x: 2, y: 7 },
  ]);

  assert.equal(slope, 0);
  assert.equal(intercept, 2);
});

test("fewer than two points give an empty fit", () => {
  const empty = { slope: 0, intercept: 0, rSquared: 0, mse: 0 };
  assert.deepEqual(linearRegression([]), empty);
  assert.deepEqual(linearRegression([{ x: 1, y: 2 }]), empty);
});

test("points at equal distance stay with the first centroid", () => {
  const centroids = [
    { x: 1, y: 0 },
    { x: 1, y: 4 },
  ];
  const points = [
    { x: 1, y: 2 },
    { x: 1, y: 3 },
  ];

  assert.deepEqual(assignClusters(points, centroids), [
    { x: 1, y: 2, cluster: 0 },
    { x: 1, y: 3, cluster: 1 },
  ]);
});

test("k-means recomputes both coordinates and stops when the centres stabilise", () => {
  const first = kMeansStep({
    points: [
      { x: 0, y: 0, cluster: 1 },
      { x: 2, y: 4, cluster: 1 },
      { x: 10, y: 8, cluster: 0 },
    ],
    centroids: [
      { x: 0, y: 0, cluster: 0 },
      { x: 10, y: 10, cluster: 1 },
    ],
    iteration: 0,
    converged: false,
  });

  assert.deepEqual(first.centroids, [
    { x: 1, y: 2, cluster: 0 },
    { x: 10, y: 8, cluster: 1 },
  ]);
  assert.equal(first.converged, false);
  const second = kMeansStep(first);
  assert.equal(second.converged, true);
  assert.equal(second.iteration, 2);
});
