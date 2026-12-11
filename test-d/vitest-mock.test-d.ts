import type { EmbeddingModelV4, ImageModelV4, LanguageModelV4 } from '@ai-sdk/provider';
import { MockEmbeddingModel } from 'ai-test-kit/embedding';
import { MockImageModel } from 'ai-test-kit/image';
import { MockLanguageModel } from 'ai-test-kit/language';
import { describe, expectTypeOf, type Mock, test, vi } from 'vitest';

/**
 * The spies of the mock models must have the `Mock` type of the Vitest that runs the tests, so that a
 * `vi.fn()` replaces a spy without a cast through `unknown`. A structurally equal `Mock` from another
 * package is not enough: TypeScript compares two different declarations member by member, and the
 * spy's construct signature then rejects a narrower parameter such as `never`.
 *
 * This imports from the published entries (built `.d.mts`) on purpose: the built declarations import
 * `Mock` from the consumer's `vitest`, which a `*.test-d.ts` compiled against `src` does not show.
 * `pnpm test:types` type-checks this file after a build.
 */
describe('mock model spies (built types)', () => {
  test('should use the Mock type of the installed Vitest', () => {
    expectTypeOf<MockLanguageModel['doGenerate']>().toEqualTypeOf<Mock<LanguageModelV4['doGenerate']>>();
    expectTypeOf<MockLanguageModel['doStream']>().toEqualTypeOf<Mock<LanguageModelV4['doStream']>>();
    expectTypeOf<MockEmbeddingModel['doEmbed']>().toEqualTypeOf<Mock<EmbeddingModelV4['doEmbed']>>();
    expectTypeOf<MockImageModel['doGenerate']>().toEqualTypeOf<Mock<ImageModelV4['doGenerate']>>();
  });

  test('should accept a vi.fn() that wraps the spy', () => {
    const language = MockLanguageModel.from('hi');
    const generate = language.doGenerate;
    language.doGenerate = vi.fn(async (options: never) => generate(options)) as typeof language.doGenerate;

    const embedding = MockEmbeddingModel.from([[0.1]]);
    const embed = embedding.doEmbed;
    embedding.doEmbed = vi.fn(async (options: never) => embed(options)) as typeof embedding.doEmbed;

    const image = MockImageModel.from(['']);
    const generateImage = image.doGenerate;
    image.doGenerate = vi.fn(async (options: never) => generateImage(options)) as typeof image.doGenerate;
  });
});
