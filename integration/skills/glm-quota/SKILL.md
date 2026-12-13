---
name: glm-quota
description: Query Z.ai GLM Coding Plan usage statistics including quota limits, model usage, and MCP tool usage
parameters:
  - name: detailed
    type: boolean
    optional: true
    description: Show detailed usage breakdown (per-model token usage)
  - name: allKeys
    type: boolean
    optional: true
    description: Show a full report for every stored API key, not only the active one
---
Query GLM quota usage: quota windows per API key and MCP tool usage.
