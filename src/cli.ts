#!/usr/bin/env node
import { Command } from "commander";
import { registerDispatchCommands } from "./commands/dispatch.js";

const program = new Command();

program
	.name("fd")
	.description("Launch agentforge subagents directly in Claude Code");

registerDispatchCommands(program);

program.parse();
