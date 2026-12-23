import type { LiveWorkspace } from '../src/lib/workspace-content';

declare global {
  namespace App {
    interface Locals {
      workspace?: LiveWorkspace;
    }
  }
}

export {};
