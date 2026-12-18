{{--
    Plain-text container for an outbox email (V9 §3).

    The body arrives already rendered from the notification template: it is the same
    string the admin outbox displays, so a customer's inbox and the delivery log can
    never describe different messages. Raw output is deliberate — this part is
    text/plain, so escaping `&` or `<` from a customer's name would print the entity
    instead of the name.
--}}
{!! $body !!}
