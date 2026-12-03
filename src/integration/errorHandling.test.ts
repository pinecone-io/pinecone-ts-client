import { PineconeConnectionError } from '../errors';
import { Pinecone } from '../index';

describe('Error handling', () => {
  describe('when API key is wrong', () => {
    test('calling control plane', async () => {
      const p = new Pinecone({
        apiKey: '123-456-789',
      });

      expect.assertions(3);
      try {
        await p.indexes.list();
      } catch (e) {
        const err = e as PineconeConnectionError;
        expect(err.name).toEqual('PineconeAuthorizationError');
        // The server's own text sits between these two parts.
        expect(err.message).toMatch(
          /^The API key you provided was rejected while calling https:\/\/api\.pinecone\.io\/indexes\./,
        );
        expect(err.message).toContain(
          'Please check your configuration values and try again.',
        );
      }
    });

    test('calling data plane', async () => {
      const p = new Pinecone({
        apiKey: '123-456-789',
      });

      expect.assertions(3);
      try {
        await p.index({ name: 'foo-index' }).query({ topK: 10, id: '1' });
      } catch (e) {
        const err = e as PineconeConnectionError;
        expect(err.name).toEqual('PineconeAuthorizationError');
        // The server's own text sits between these two parts.
        expect(err.message).toMatch(
          /^The API key you provided was rejected while calling https:\/\/api\.pinecone\.io\/indexes\/foo-index\./,
        );
        expect(err.message).toContain(
          'Please check your configuration values and try again.',
        );
      }
    });

    describe('when network error occurs', () => {
      let p;
      beforeEach(() => {
        p = new Pinecone({
          apiKey: process.env.PINECONE_API_KEY || '',
          fetchApi: async () => {
            throw new Error('network failure');
          },
        });
      });

      test('calling control plane', async () => {
        expect.assertions(4);
        try {
          await p.indexes.list();
        } catch (e) {
          const err = e as PineconeConnectionError;
          expect(err.name).toEqual('PineconeConnectionError');
          expect(err.message).toEqual(
            'Request failed to reach Pinecone. This can occur for reasons such as network problems that prevent the request from being completed, or a Pinecone API outage. Check your network connection, and visit https://status.pinecone.io/ to see whether any outages are ongoing.',
          );
          // @ts-ignore
          expect(err.cause.name).toEqual('Error');
          // @ts-ignore
          expect(err.cause.message).toEqual('network failure');
        }
      });

      test('calling data plane', async () => {
        try {
          await p.index({ name: 'foo-index' }).query({ topK: 10, id: '1' });
        } catch (e) {
          const err = e as PineconeConnectionError;
          expect(err.name).toEqual('PineconeConnectionError');
          expect(err.message).toEqual(
            'Request failed to reach Pinecone. This can occur for reasons such as network problems that prevent the request from being completed, or a Pinecone API outage. Check your network connection, and visit https://status.pinecone.io/ to see whether any outages are ongoing.',
          );
        }
      });
    });
  });
});
