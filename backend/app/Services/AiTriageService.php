<?php

declare(strict_types=1);

namespace App\Services;

use App\Enums\TicketSentiment;
use App\Enums\TicketUrgency;
use App\Models\Ticket;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use RuntimeException;
use UnexpectedValueException;

final class AiTriageService
{
    private const SUMMARY_LIMIT = 500;

    /**
     * Send the ticket to Gemini and return the validated triage result.
     */
    public function triage(Ticket $ticket): AiTriageResult
    {
        $apiKey = (string) config('services.gemini.key');

        if ($apiKey === '') {
            throw new RuntimeException('The Gemini API key is not configured.');
        }

        $url = sprintf(
            '%s/models/%s:generateContent',
            rtrim((string) config('services.gemini.base_url'), '/'),
            (string) config('services.gemini.model'),
        );

        $response = Http::acceptJson()
            ->asJson()
            ->withHeaders(['x-goog-api-key' => $apiKey])
            ->connectTimeout((int) config('services.gemini.connect_timeout', 5))
            ->timeout((int) config('services.gemini.timeout', 15))
            ->post($url, $this->payload($this->prompt($ticket)));

        if ($response->failed()) {
            throw new RuntimeException(sprintf('Gemini request failed with status [%d].', $response->status()));
        }

        $text = (string) $response->json('candidates.0.content.parts.0.text', '');

        return $this->makeResult($this->decode($text));
    }

    /**
     * Build a deterministic result when Gemini is unavailable.
     */
    public function fallback(Ticket $ticket): AiTriageResult
    {
        $body = $this->customerMessage($ticket);
        $summary = Str::of($ticket->subject);

        if ($body !== '') {
            $summary = $summary->append(' - ')->append($body);
        }

        return new AiTriageResult(
            summary: $summary->squish()->limit(self::SUMMARY_LIMIT, '')->toString(),
            urgency: TicketUrgency::tryFrom((string) $ticket->priority) ?? TicketUrgency::Medium,
            sentiment: $this->detectSentiment($ticket->subject.' '.$body),
            isFallback: true,
        );
    }

    private function makeResult(mixed $decoded): AiTriageResult
    {
        if (! is_array($decoded)) {
            throw new UnexpectedValueException('The Gemini response payload is not a JSON object.');
        }

        if (isset($decoded['summary']) && is_string($decoded['summary'])) {
            $decoded['summary'] = Str::of($decoded['summary'])
                ->squish()
                ->limit(self::SUMMARY_LIMIT, '')
                ->toString();
        }

        /** @var array{summary: string, urgency: string, sentiment: string} $validated */
        $validated = Validator::make($decoded, [
            'summary' => ['required', 'string', 'max:'.self::SUMMARY_LIMIT],
            'urgency' => ['required', 'string', Rule::enum(TicketUrgency::class)],
            'sentiment' => ['required', 'string', Rule::enum(TicketSentiment::class)],
        ])->validate();

        return new AiTriageResult(
            summary: $validated['summary'],
            urgency: TicketUrgency::from($validated['urgency']),
            sentiment: TicketSentiment::from($validated['sentiment']),
        );
    }

    private function decode(string $text): mixed
    {
        $json = trim($text);
        $json = (string) preg_replace('/^```(?:json)?\s*/i', '', $json);
        $json = (string) preg_replace('/\s*```$/', '', $json);

        if ($json === '') {
            throw new UnexpectedValueException('Gemini returned an empty response.');
        }

        return json_decode($json, true, 512, JSON_THROW_ON_ERROR);
    }

    private function prompt(Ticket $ticket): string
    {
        return implode("\n", [
            'You are an AI assistant that triages support tickets for a B2B helpdesk.',
            'Analyse the ticket below and respond with a single JSON object only.',
            'The JSON object must contain exactly these fields:',
            '- summary: a concise one or two sentence summary (max 500 characters) of the customer problem.',
            '- urgency: one of "low", "medium", "high", "critical".',
            '- sentiment: one of "positive", "neutral", "negative", "frustrated".',
            'Do not wrap the JSON in markdown fences and do not add extra commentary.',
            '',
            'Subject: '.$ticket->subject,
            'Customer message: '.$this->customerMessage($ticket),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(string $prompt): array
    {
        return [
            'contents' => [
                ['parts' => [['text' => $prompt]]],
            ],
            'generationConfig' => [
                'temperature' => 0.2,
                'responseMimeType' => 'application/json',
                'responseSchema' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'summary' => ['type' => 'STRING'],
                        'urgency' => ['type' => 'STRING', 'enum' => TicketUrgency::values()],
                        'sentiment' => ['type' => 'STRING', 'enum' => TicketSentiment::values()],
                    ],
                    'required' => ['summary', 'urgency', 'sentiment'],
                ],
            ],
        ];
    }

    private function customerMessage(Ticket $ticket): string
    {
        $messages = $ticket->relationLoaded('messages')
            ? $ticket->messages
            : $ticket->messages()->orderBy('created_at')->get();

        foreach ($messages as $message) {
            if (! $message->is_internal_note) {
                return (string) $message->body;
            }
        }

        return '';
    }

    private function detectSentiment(string $text): TicketSentiment
    {
        $text = Str::lower($text);

        $frustrated = ['angry', 'furious', 'unacceptable', 'ridiculous', 'terrible', 'worst', 'fed up', 'useless', 'disappointed'];
        $negative = ['broken', 'error', 'fail', 'failed', 'not working', 'cannot', "can't", 'issue', 'problem', 'down', 'crash', 'bug'];
        $positive = ['thank', 'thanks', 'great', 'love', 'awesome', 'appreciate', 'perfect', 'excellent'];

        if (Str::contains($text, $frustrated)) {
            return TicketSentiment::Frustrated;
        }

        if (Str::contains($text, $negative)) {
            return TicketSentiment::Negative;
        }

        if (Str::contains($text, $positive)) {
            return TicketSentiment::Positive;
        }

        return TicketSentiment::Neutral;
    }
}
