#!/usr/bin/env node
const usage = `harnessbench

A neutral benchmark for persistent memory and skill learning in coding-agent harnesses.

Usage:
  harnessbench --help
  harnessbench --version

This repository is the benchmark harness. Scenario suites and adapters are added next.
`;

const args = process.argv.slice(2);
if (args.includes("--version") || args.includes("-v")) {
  console.log("0.0.0");
} else {
  console.log(usage);
}
