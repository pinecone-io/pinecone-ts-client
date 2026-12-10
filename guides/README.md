# Pinecone TypeScript SDK Documentation

Detailed guides for using the Pinecone TypeScript SDK.

## Index Management

- [Serverless Indexes](./index-management/serverless-indexes.md) - Create serverless indexes for document, full-text, and vector search
- [Pod Indexes](./index-management/pod-indexes.md) - Manage existing pod-based indexes
- [Collections](./index-management/collections.md) - Static copies of pod-based indexes
- [Backups](./index-management/backups.md) - Create and restore from serverless index backups
- [Backup Schedules](./index-management/backup-schedules.md) - Create and manage recurring index backups
- [Common Operations](./index-management/shared-operations.md) - List, describe, delete, and configure indexes

## Data Operations

- [Working with Documents](./data-operations/working-with-documents.md) - Store, search, fetch, update, and delete documents
- [Working with Vectors](./data-operations/working-with-vectors.md) - Upsert, query, fetch, update, and delete vectors
- [Namespaces](./data-operations/namespaces.md) - Organize documents and vectors within an index
- [Metadata Filtering](./data-operations/metadata-filtering.md) - Advanced filtering with operators
- [Bulk Import](./data-operations/bulk-import.md) - Import large datasets from object storage

## Inference

- [Inference API](./inference/inference-api.md) - Use standalone embedding and reranking models
- [Legacy Integrated Indexes](./inference/integrated-inference.md) - Indexes created with `createForModel`, and the legacy Records API

## Assistant

- [Getting Started](./assistant/getting-started.md) - Quick start guide for Pinecone Assistant
- [Chat Operations](./assistant/chat.md) - Chat, streaming, and context retrieval
- [File Management](./assistant/file-management.md) - Upload, list, and manage files

## TypeScript Features

- [Type Safety](./typescript-features/type-safety.md) - Generic metadata types and type-safe operations
- [Async Patterns](./typescript-features/async-patterns.md) - Best practices for async/await
- [Error Handling](./typescript-features/error-handling.md) - Error types and recovery strategies

## Upgrading

- [v10 Migration Guide](./upgrading/v10-migration.md) - Upgrading from v9.x to v10.x
- [v9 Migration Guide](./upgrading/v9-migration.md) - Upgrading from v8.x to v9.x
- [v8 Migration Guide](./upgrading/v8-migration.md) - Upgrading from v7.x to v8.x
- [v2 Migration Guide](./upgrading/v2-migration.md) - Upgrading from v1.x to v2.x
- [v1 Migration Guide](./upgrading/v1-migration.md) - Upgrading from v0.x to v1.x

## Additional Resources

- [FAQ](./faq.md) - Frequently asked questions and troubleshooting
- [API Reference](https://sdk.pinecone.io/typescript/classes/Pinecone.html) - Complete TypeDoc API documentation
- [Official Docs](https://docs.pinecone.io) - Conceptual guides and tutorials
