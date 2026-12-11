import { generateText, streamText } from 'ai';
import { describe, expect, test, vi } from 'vitest';
import { Errors } from '../errors.js';
import { Streams } from '../streams.js';
import { Language } from './language.js';
import { MockLanguageModel } from './mock-language-model.js';
import { Options } from './options.js';

describe('MockLanguageModel', () => {
  describe('generate', () => {
    test('should return text content from a string shorthand', async () => {
      // Arrange
      const model = MockLanguageModel.from('Hello, world!');

      // Act
      const result = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(result.text).toBe('Hello, world!');
    });

    test('should throw from an Error shorthand', async () => {
      // Arrange
      const model = MockLanguageModel.from(new Error('boom'));

      // Act
      const result = generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      await expect(result).rejects.toThrow();
    });

    test('should return explicit content built from ContentParts atoms', async () => {
      // Arrange
      const model = MockLanguageModel.from({ content: [Language.text('explicit')] });

      // Act
      const result = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(result.text).toBe('explicit');
      expect(result.finishReason).toBe('stop');
    });

    test('should accept a unified finish-reason string in the content form', async () => {
      // Arrange
      const model = MockLanguageModel.from({ content: [Language.text('truncated')], finishReason: 'length' });

      // Act
      const result = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(result.finishReason).toBe('length');
    });

    test('should resolve the generate form from a function of the call options', async () => {
      // Arrange
      const model = MockLanguageModel.from({
        doGenerate: async (options) => Language.result(`prompt-parts:${options.prompt.length}`),
      });

      // Act
      const result = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(result.text).toBe('prompt-parts:1');
    });

    test('should surface a tool call from Language.toolCall', async () => {
      // Arrange
      const model = MockLanguageModel.from({
        content: [Language.toolCall({ toolCallId: 'call-1', toolName: 'weather', input: { city: 'Tokyo' } })],
      });

      // Act
      const result = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(result.toolCalls.length).toBe(1);
      expect(result.toolCalls[0]!.toolName).toBe('weather');
    });
  });

  describe('stream', () => {
    test('should stream text from a string shorthand', async () => {
      // Arrange
      const model = MockLanguageModel.from('Hello World');

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('Hello World');
    });

    test('should stream from a pre-built stream result in the stream form', async () => {
      // Arrange
      const model = MockLanguageModel.from({ doStream: Language.streamResult('streamed') });

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('streamed');
    });

    test('should stream from composed StreamParts', async () => {
      // Arrange
      const chunks = [Language.streamStart(), ...Language.streamText('abcdef', { length: 2 }), Language.streamFinish()];
      const model = MockLanguageModel.from({ doStream: chunks });

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('abcdef');
    });

    test('should derive a stream from content', async () => {
      // Arrange
      const model = MockLanguageModel.from({ content: [Language.text('derived')] });

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('derived');
    });

    test('should make a string and the equivalent content stream identically', async () => {
      // Arrange
      const fromString = MockLanguageModel.from('Hello');
      const fromContent = MockLanguageModel.from({ content: [Language.text('Hello')] });
      const callOptions = { prompt: [] } as never;

      // Act
      const stringParts = await Streams.toArray((await fromString.doStream(callOptions)).stream);
      const contentParts = await Streams.toArray((await fromContent.doStream(callOptions)).stream);

      // Assert
      expect(stringParts).toEqual(contentParts);
    });

    test('should stream from a chunks object with delays', async () => {
      // Arrange
      const model = MockLanguageModel.from({
        doStream: { chunks: [...Language.streamText('fast'), Language.streamFinish()], chunkDelayInMs: 0 },
      });

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('fast');
    });

    test('should resolve the stream form from a function of the call options', async () => {
      // Arrange
      const model = MockLanguageModel.from({
        doStream: async (options) => Language.streamResult(options.prompt.length > 0 ? 'has-prompt' : 'empty'),
      });

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('has-prompt');
    });

    test('should stream from a bare ReadableStream in the stream form', async () => {
      // Arrange
      const parts = [Language.streamStart(), ...Language.streamText('piped'), Language.streamFinish()];
      const model = MockLanguageModel.from({ doStream: Streams.from(parts) });

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('piped');
    });

    test('should drain a bare-array doStream under fake timers without advancing them', async () => {
      // Arrange
      vi.useFakeTimers();
      try {
        const model = MockLanguageModel.from({ doStream: [...Language.streamText('Hello'), Language.streamFinish()] });

        // Act
        const { stream } = await model.doStream(MockLanguageModel.callOptions());
        const parts = await Streams.toArray(stream);

        // Assert
        expect(parts.length).toBe(4);
      } finally {
        vi.useRealTimers();
      }
    });

    test('should error with an AbortError when the call abortSignal fires mid-stream', async () => {
      // Arrange
      const controller = new AbortController();
      const parts = [Language.streamStart(), ...Language.streamText('Hello World'), Language.streamFinish()];
      const model = MockLanguageModel.from({ doStream: { chunks: parts, chunkDelayInMs: 10 } });
      const { stream } = await model.doStream({ prompt: [], abortSignal: controller.signal } as never);
      const reader = stream.getReader();

      // Act
      const first = await reader.read();
      controller.abort();
      const error = await reader.read().catch((e: unknown) => e);

      // Assert
      expect(first.value).toEqual(parts[0]);
      expect(error).toBeInstanceOf(DOMException);
      expect((error as DOMException).name).toBe('AbortError');
    });

    test('should error with a TimeoutError when the call abortSignal is a deadline that fires mid-stream', async () => {
      // Arrange
      const signal = AbortSignal.timeout(10);
      const parts = [Language.streamStart(), ...Language.streamText('Hello World'), Language.streamFinish()];
      const model = MockLanguageModel.from({ doStream: { chunks: parts, chunkDelayInMs: 5_000 } });
      const { stream } = await model.doStream({ prompt: [], abortSignal: signal } as never);
      const reader = stream.getReader();

      // Act
      const first = await reader.read();
      const error = await reader.read().catch((e: unknown) => e);

      // Assert
      expect(first.value).toEqual(parts[0]);
      expect(error).toBeInstanceOf(DOMException);
      expect((error as DOMException).name).toBe('TimeoutError');
    });
  });

  describe('delays', () => {
    test('should resolve a delayed generate result only once the delay has elapsed', async () => {
      // Arrange
      vi.useFakeTimers();
      try {
        const model = MockLanguageModel.from({ doGenerate: { content: [Language.text('slow')], delayInMs: 5_000 } });

        // Act
        const result = Promise.resolve(model.doGenerate(MockLanguageModel.callOptions()));
        let settled = false;
        void result.then(() => {
          settled = true;
        });
        await vi.advanceTimersByTimeAsync(4_999);
        const settledEarly = settled;
        await vi.advanceTimersByTimeAsync(1);

        // Assert
        expect(settledEarly).toBe(false);
        expect((await result).content).toEqual([Language.text('slow')]);
      } finally {
        vi.useRealTimers();
      }
    });

    test('should not leak the delay option into the generate result', async () => {
      // Arrange
      const model = MockLanguageModel.from({ content: [Language.text('instant')], delayInMs: 0 });

      // Act
      const result = await model.doGenerate(MockLanguageModel.callOptions());

      // Assert
      expect('delayInMs' in result).toBe(false);
    });

    test('should reject with the configured error once the delay has elapsed', async () => {
      // Arrange
      vi.useFakeTimers();
      try {
        const error = Errors.serviceUnavailable();
        const model = MockLanguageModel.from({ doGenerate: { error, delayInMs: 5_000 } });

        // Act
        const outcome = Promise.resolve(model.doGenerate(MockLanguageModel.callOptions())).catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(5_000);

        // Assert
        expect(await outcome).toBe(error);
      } finally {
        vi.useRealTimers();
      }
    });

    test('should reject with an AbortError when the call abortSignal fires mid-delay', async () => {
      // Arrange
      vi.useFakeTimers();
      try {
        const controller = new AbortController();
        const model = MockLanguageModel.from({ doGenerate: { content: [Language.text('slow')], delayInMs: 5_000 } });

        // Act
        const outcome = Promise.resolve(
          model.doGenerate(MockLanguageModel.callOptions({ abortSignal: controller.signal })),
        ).catch((e: unknown) => e);
        controller.abort();
        const error = await outcome;

        // Assert
        expect(error).toBeInstanceOf(DOMException);
        expect((error as DOMException).name).toBe('AbortError');
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    test('should reject with a TimeoutError when the call abortSignal is a deadline that fires mid-delay', async () => {
      // Arrange
      const signal = AbortSignal.timeout(10);
      const model = MockLanguageModel.from({ doGenerate: { content: [Language.text('slow')], delayInMs: 5_000 } });

      // Act
      const error = await Promise.resolve(
        model.doGenerate(MockLanguageModel.callOptions({ abortSignal: signal })),
      ).catch((e: unknown) => e);

      // Assert
      expect(error).toBeInstanceOf(DOMException);
      expect((error as DOMException).name).toBe('TimeoutError');
    });

    test('should schedule no timer when no delay is configured', async () => {
      // Arrange
      vi.useFakeTimers();
      const scheduled = vi.spyOn(globalThis, 'setTimeout');
      try {
        const model = MockLanguageModel.from({ content: [Language.text('instant')] });

        // Act
        const result = await model.doGenerate(MockLanguageModel.callOptions());

        // Assert
        expect(result.content).toEqual([Language.text('instant')]);
        expect(scheduled.mock.calls.length).toBe(0);
      } finally {
        scheduled.mockRestore();
        vi.useRealTimers();
      }
    });

    test('should treat an explicit 0 or null delay as no timer', async () => {
      // Arrange
      vi.useFakeTimers();
      const scheduled = vi.spyOn(globalThis, 'setTimeout');
      try {
        const zero = MockLanguageModel.from({ doGenerate: { content: [Language.text('zero')], delayInMs: 0 } });
        const nulled = MockLanguageModel.from({ doGenerate: { content: [Language.text('null')], delayInMs: null } });

        // Act
        const zeroResult = await zero.doGenerate(MockLanguageModel.callOptions());
        const nullResult = await nulled.doGenerate(MockLanguageModel.callOptions());

        // Assert
        expect(zeroResult.content).toEqual([Language.text('zero')]);
        expect(nullResult.content).toEqual([Language.text('null')]);
        expect(scheduled.mock.calls.length).toBe(0);
      } finally {
        scheduled.mockRestore();
        vi.useRealTimers();
      }
    });
  });

  describe('sequencing', () => {
    test('should advance through an array of responses per call', async () => {
      // Arrange
      const model = MockLanguageModel.from(['first', 'second']);

      // Act
      const a = await generateText({ model, prompt: 'Hi', ...Options.generate });
      const b = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(a.text).toBe('first');
      expect(b.text).toBe('second');
    });

    test('should clamp to the last response once the array is exhausted', async () => {
      // Arrange
      const model = MockLanguageModel.from(['only-first', 'last']);

      // Act
      await generateText({ model, prompt: 'Hi', ...Options.generate });
      await generateText({ model, prompt: 'Hi', ...Options.generate });
      const third = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(third.text).toBe('last');
    });
  });

  describe('single-method helpers', () => {
    test('stream() should drive doStream from the response', async () => {
      // Arrange
      const model = MockLanguageModel.stream('streamed');

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('streamed');
    });

    test('stream() should leave doGenerate unimplemented', async () => {
      // Arrange
      const model = MockLanguageModel.stream('streamed');

      // Act
      const result = model.doGenerate(MockLanguageModel.callOptions());

      // Assert
      await expect(result).rejects.toThrow();
    });

    test('stream() should accept a pre-built stream result', async () => {
      // Arrange
      const model = MockLanguageModel.stream(Language.streamResult('via streamResult'));

      // Act
      const result = streamText({ model, prompt: 'Hi', ...Options.stream });
      const text = (await Streams.toArray(result.textStream)).join('');

      // Assert
      expect(text).toBe('via streamResult');
    });

    test('generate() should drive doGenerate from the response', async () => {
      // Arrange
      const model = MockLanguageModel.generate('generated');

      // Act
      const result = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(result.text).toBe('generated');
    });

    test('generate() should leave doStream unimplemented', async () => {
      // Arrange
      const model = MockLanguageModel.generate('generated');

      // Act
      const result = model.doStream(MockLanguageModel.callOptions());

      // Assert
      await expect(result).rejects.toThrow();
    });
  });

  describe('vitest integration', () => {
    test('should record calls on the vi.fn spy', async () => {
      // Arrange
      const model = MockLanguageModel.from('hi');

      // Act
      await generateText({ model, prompt: 'question', ...Options.generate });

      // Assert
      expect(model.doGenerate).toHaveBeenCalledTimes(1);
      const callArgs = model.doGenerate.mock.calls[0]!;
      expect(callArgs[0].prompt).toEqual([{ role: 'user', content: [{ type: 'text', text: 'question' }] }]);
    });

    test('should record calls on the native call array', async () => {
      // Arrange
      const model = MockLanguageModel.from('hi');

      // Act
      await generateText({ model, prompt: 'question', ...Options.generate });

      // Assert
      expect(model.doGenerate.mock.calls.length).toBe(1);
      expect(model.doGenerate.mock.calls[0]![0].prompt).toEqual([
        { role: 'user', content: [{ type: 'text', text: 'question' }] },
      ]);
    });

    test('should not call the fallback when the primary succeeds', async () => {
      // Arrange
      const primary = MockLanguageModel.from('primary');
      const fallback = MockLanguageModel.from('fallback');

      // Act
      await generateText({ model: primary, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(primary.doGenerate).toHaveBeenCalledTimes(1);
      expect(fallback.doGenerate).toHaveBeenCalledTimes(0);
    });

    test('should be cleared by vi.clearAllMocks()', async () => {
      // Arrange
      const model = MockLanguageModel.from('hi');
      await generateText({ model, prompt: 'question', ...Options.generate });
      await streamText({ model, prompt: 'question', ...Options.stream }).consumeStream();

      // Act
      vi.clearAllMocks();

      // Assert
      expect(model.doGenerate.mock.calls.length).toBe(0);
      expect(model.doStream.mock.calls.length).toBe(0);
    });
  });

  describe('callOptions', () => {
    test('should build valid options defaulting the prompt', () => {
      // Act
      const options = MockLanguageModel.callOptions();

      // Assert
      expect(options.prompt).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Hello!' }] }]);
    });

    test('should merge overrides', () => {
      // Act
      const options = MockLanguageModel.callOptions({ temperature: 0.5 });

      // Assert
      expect(options.temperature).toBe(0.5);
      expect(options.prompt.length).toBe(1);
    });

    test('a built result can drive the doGenerate spy directly', async () => {
      // Arrange
      const model = MockLanguageModel.from();
      model.doGenerate.mockResolvedValue(Language.result('stubbed'));

      // Act
      const result = await generateText({ model, prompt: 'Hi', ...Options.generate });

      // Assert
      expect(result.text).toBe('stubbed');
    });
  });

  describe('identity', () => {
    test('should default provider and auto-increment modelId', () => {
      // Arrange
      const a = MockLanguageModel.from();
      const b = MockLanguageModel.from();

      // Act + Assert
      expect(a.provider).toBe('mock-provider');
      expect(a.modelId).not.toBe(b.modelId);
    });

    test('should honor provider and modelId overrides', () => {
      // Arrange
      const model = MockLanguageModel.from('hi', { provider: 'acme', modelId: 'acme-1' });

      // Act + Assert
      expect(model.provider).toBe('acme');
      expect(model.modelId).toBe('acme-1');
    });
  });
});
