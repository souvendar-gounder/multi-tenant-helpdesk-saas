<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Ticket\StoreTicketMessageRequest;
use App\Http\Requests\Ticket\StoreTicketRequest;
use App\Http\Requests\Ticket\TicketFilterRequest;
use App\Http\Requests\Ticket\UpdateTicketRequest;
use App\Http\Resources\TicketMessageResource;
use App\Http\Resources\TicketResource;
use App\Models\Ticket;
use App\Services\TicketService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class TicketController extends Controller
{
    public function __construct(private readonly TicketService $tickets) {}

    public function index(TicketFilterRequest $request): AnonymousResourceCollection
    {
        $tickets = $this->tickets->list($request->user(), $request->validated());

        return TicketResource::collection($tickets);
    }

    public function store(StoreTicketRequest $request): JsonResponse
    {
        $ticket = $this->tickets->create($request->user(), $request->validated());

        return (new TicketResource($ticket))->response()->setStatusCode(201);
    }

    public function show(Request $request, Ticket $ticket): TicketResource
    {
        return new TicketResource($this->tickets->show($request->user(), $ticket->id));
    }

    public function update(UpdateTicketRequest $request, Ticket $ticket): TicketResource
    {
        return new TicketResource(
            $this->tickets->update($request->user(), $ticket->id, $request->validated()),
        );
    }

    public function storeMessage(StoreTicketMessageRequest $request, Ticket $ticket): JsonResponse
    {
        $message = $this->tickets->addMessage($request->user(), $ticket->id, $request->validated());

        return (new TicketMessageResource($message))->response()->setStatusCode(201);
    }
}
