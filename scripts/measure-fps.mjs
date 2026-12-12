#!/usr/bin/env node
// A107 throughput and paced phone regression. measure-regions adds pass and pixel checks.
import { runRegions } from './measure-regions.mjs';

await runRegions({ report: 'fps', detailed: false });
