# Backend

## Qualidade editorial e embeddings

A checagem de afirmações sem fonte e de uso de experiência real acontece nos **fluxos que possuem uma etapa de revisão**. Jobs individuais não passam por revisão e, portanto, não recebem essas penalidades.

Os embeddings são opcionais e usam a chave OpenAI cadastrada em Chaves de API. Sem ela, a indexação é um no-op e as buscas continuam usando recência ou busca textual em português. O worker indexa artigos e cases publicados em lotes de 20, no máximo uma vez por minuto.

O painel de consumo atual só registra jobs e etapas de fluxo. Para não criar uma fonte de uso incompatível, o consumo de tokens de embeddings é registrado no log do worker (`embedding usage`, com modelo e quantidade de tokens), em vez de ser somado ao painel.

`GET /api/embeddings/status` (staff) informa se o recurso está ativo e quantos artigos e cases publicados estão indexados.
