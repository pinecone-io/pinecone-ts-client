import { Pinecone } from '../../../index';
import type { RestoreDeploymentRequest } from '../../../index';

describe('the restore deployment narrows like 9.x', () => {
  test('managed and byoc narrow to their required fields', () => {
    const describeTarget = (deployment: RestoreDeploymentRequest): string => {
      switch (deployment.deploymentType) {
        case 'managed': {
          const cloud: string = deployment.cloud;
          const region: string = deployment.region;
          return `${cloud}/${region}`;
        }
        case 'byoc': {
          const environment: string = deployment.environment;
          return environment;
        }
        default:
          return 'unknown';
      }
    };
    expect(
      describeTarget({
        deploymentType: 'managed',
        cloud: 'aws',
        region: 'us-west-2',
      }),
    ).toBe('aws/us-west-2');
    expect(
      describeTarget({ deploymentType: 'byoc', environment: 'aws-us-east-1' }),
    ).toBe('aws-us-east-1');
  });

  test('a narrowed managed deployment is sent under its wire names', async () => {
    const bodies: unknown[] = [];
    const pc = new Pinecone({
      apiKey: 'mock-key',
      controllerHostUrl: 'https://restore.test.pinecone.io',
      maxRetries: 0,
      fetchApi: async (_input: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(
          JSON.stringify({ restore_job_id: 'r1', index_id: 'i1' }),
          { status: 202, headers: { 'content-type': 'application/json' } },
        );
      },
    });
    const deployment: RestoreDeploymentRequest = {
      deploymentType: 'managed',
      cloud: 'aws',
      region: 'us-west-2',
    };
    await pc.backups.createIndex('b1', { name: 'restored', deployment });
    expect(bodies).toEqual([
      {
        name: 'restored',
        deployment: {
          deployment_type: 'managed',
          cloud: 'aws',
          region: 'us-west-2',
        },
      },
    ]);
  });
});
