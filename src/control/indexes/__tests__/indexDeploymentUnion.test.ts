import { Pinecone } from '../../../index';
import type { IndexDeployment, PodDeployment } from '../../../index';

const describeWith = async (deployment: object) => {
  const pc = new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: 'https://deployment.test.pinecone.io',
    maxRetries: 0,
    fetchApi: async () =>
      new Response(
        JSON.stringify({
          name: 'idx',
          host: 'idx.test.pinecone.io',
          deployment,
          schema: { fields: {} },
          deletion_protection: 'disabled',
          status: { ready: true, state: 'Ready' },
          tags: {},
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
  });
  return (await pc.indexes.describe('idx')).deployment;
};

describe('IndexModel.deployment narrows like 9.x', () => {
  test('managed narrows to required cloud and region', async () => {
    const deployment = await describeWith({
      deployment_type: 'managed',
      cloud: 'aws',
      region: 'us-east-1',
    });
    if (deployment.deploymentType !== 'managed') throw new Error('not managed');
    const cloud: string = deployment.cloud;
    const region: string = deployment.region;
    expect([cloud, region]).toEqual(['aws', 'us-east-1']);
  });

  test('byoc narrows to a required environment', async () => {
    const deployment = await describeWith({
      deployment_type: 'byoc',
      environment: 'aws-us-east-1-b921',
    });
    if (deployment.deploymentType !== 'byoc') throw new Error('not byoc');
    const environment: string = deployment.environment;
    expect(environment).toBe('aws-us-east-1-b921');
  });

  test('pod narrows to environment, pod type, replicas and shards', async () => {
    const deployment = await describeWith({
      deployment_type: 'pod',
      environment: 'us-east1-gcp',
      pod_type: 'p1.x1',
      replicas: 2,
      shards: 1,
    });
    if (deployment.deploymentType !== 'pod') throw new Error('not pod');
    const pod: PodDeployment = deployment;
    const podType: string = pod.podType;
    expect([pod.environment, podType, pod.replicas, pod.shards]).toEqual([
      'us-east1-gcp',
      'p1.x1',
      2,
      1,
    ]);
  });

  test('an unknown deployment type passes through and matches no case', async () => {
    const deployment: IndexDeployment = await describeWith({
      deployment_type: 'edge',
      site: 'x',
    });
    expect(deployment).toEqual({ deploymentType: 'edge' });
    expect(['managed', 'byoc', 'pod']).not.toContain(deployment.deploymentType);
  });

  test('the union is exhaustive over the documented kinds', () => {
    const describeKind = (deployment: IndexDeployment): string => {
      switch (deployment.deploymentType) {
        case 'managed':
          return `${deployment.cloud}/${deployment.region}`;
        case 'byoc':
          return deployment.environment;
        case 'pod':
          return deployment.podType;
        default:
          return 'unknown';
      }
    };
    expect(
      describeKind({
        deploymentType: 'managed',
        cloud: 'gcp',
        region: 'us-central1',
      }),
    ).toBe('gcp/us-central1');
  });
});
