# Draft contract: Mexico

**Versión 0.2. BORRADOR. SIN APROBAR. SIN PUBLICAR.** Nadie ha firmado este texto y ninguna app lo muestra. Es el contrato para restaurantes en México, para revisión del abogado (MESITA-3274, MESITA-7251). Lo que está en `[____]` lo llena el abogado; lo que está en `{llaves}` lo llena Mesita al firmar. Any change to it adds one to its version ([the rule](../credit-lines/sign-the-credit-account.md#the-planned-order-not-built)). The other two contracts are [United States](draft-contract-united-states.md) and [Canada](draft-contract-canada.md): the same business rules under the same clause numbers. What the lawyer must decide is [For the lawyer: termination](for-the-lawyer-termination.md#the-contract).

## Contrato de Cuenta Commerce de Mesita: México

### En palabras simples

**Qué es Mesita.** Mesita es una plataforma de tecnología para restaurantes. Da la infraestructura para vender consumo por adelantado: los clientes encuentran un restaurante, le compran crédito y lo gastan ahí. Mesita registra cada crédito vendido y cada crédito gastado. Mesita no es un banco, no presta dinero y no es quien vende la comida.

**El trato.**

1. **El Restaurante vende crédito por adelantado.** El cliente paga hoy. El dinero llega a la cuenta de Stripe del Restaurante, menos las comisiones.
2. **El cliente recibe un bono.** Puede gastar un poco más de lo que pagó.
3. **El Restaurante paga ese crédito con comida y bebida, a los precios normales de su menú.** No lo paga con dinero mientras la cuenta está abierta.

**Un ejemplo.** Un cliente paga $2,000 y recibe $2,400 de crédito. El Restaurante recibe los $2,000, menos la comisión de Mesita (5%, $100) y la de Stripe. A cambio, debe $2,400 de comida y bebida. Si el cliente viene y consume $600 de su menú, el Restaurante todavía le debe $1,800.

**Qué firma usted.** El crédito que los clientes no han gastado es una deuda, y usted responde por ella en persona, hasta el Límite. Si la cuenta termina y queda crédito sin gastar, esa parte se paga con dinero.

Esta sección explica el contrato. Si algo aquí no coincide con las cláusulas, valen las cláusulas.

### Datos de este contrato

| Dato | Valor |
| --- | --- |
| Contrato | México, versión 0.2 |
| Responsable ("usted") | {nombre completo, como aparece en su identificación} |
| Identificación verificada | {tipo, país y fecha de verificación} |
| Correo y teléfono para avisos | {correo} · {teléfono} |
| Restaurante | {nombre y dirección en Mesita} · {identificador en Mesita} |
| Cuenta Commerce | Número {1, 2, 3…} de este Restaurante |
| Límite | US$10,000, igual a {monto en pesos mexicanos} al tipo de cambio del {fecha} ({fuente}) |
| País del Restaurante | México |
| Mesita | Canzeco Inc, sociedad de Delaware, Estados Unidos, con domicilio en `[____]` |

### 1. Qué es este contrato

1.1. Este contrato abre una Cuenta Commerce para el Restaurante. Con ella, el Restaurante vende crédito a sus clientes por medio de Mesita y cobra con su propia cuenta de Stripe.

1.2. Usted firma **a título personal**. Usted declara que controla el Restaurante en Mesita y que puede tomar estas decisiones por él.

1.3. Cada sucursal tiene su propia Cuenta Commerce y su propio contrato.

### 2. Palabras que usamos

- **Crédito:** el saldo que un cliente tiene para gastar en el Restaurante. Incluye lo que pagó y el bono.
- **Bono:** el crédito adicional que se muestra al cliente antes de pagar.
- **Deuda:** todo el Crédito que los clientes tienen en esta Cuenta Commerce en un momento dado.
- **Registro:** la lista de movimientos que Mesita guarda de esta cuenta.

### 3. La Deuda es de usted

3.1. **Usted debe la Deuda personalmente, de forma directa y por el total.** Es una obligación propia y principal, no una simple fianza. Responde con su patrimonio. Mientras la cuenta está abierta, se la debe a los clientes y la paga respetando el Crédito. Al terminar, se la debe a Mesita (cláusula 9).

3.2. Si alguien más también debe la Deuda, como la empresa que opera el Restaurante, usted responde junto con ella como **obligado solidario**. Mesita puede cobrarle el total a usted sin cobrarle antes a nadie más. Usted renuncia a los beneficios de orden, excusión y división, hasta donde la ley lo permita.

3.3. Este contrato no libera a la empresa que opera el Restaurante ni a quien reciba el dinero de las ventas.

3.4. Usted debe la Deuda aunque el dinero de las ventas haya llegado a una cuenta que no es suya.

### 4. El límite

4.1. La Deuda puede llegar hasta el Límite. El Bono cuenta. El monto en pesos queda fijo desde la firma.

4.2. Al llegar al Límite, las ventas de Crédito se detienen hasta que los clientes gasten una parte.

4.3. Mesita puede bajar el Límite o detener ventas nuevas, y le dirá por qué. Eso no cancela el Crédito ya vendido.

4.4. El Límite puede cambiar sin terminar este contrato. Para subirlo, usted firma una ampliación corta; lo demás sigue igual.

4.5. El Límite controla cuánto Crédito se vende. No limita la comisión de Stripe ni los cargos por pagar tarde.

### 5. Cómo se cuenta la Deuda

5.1. La venta de Crédito y los Bonos suben la Deuda. El Crédito gastado y los reembolsos la bajan. Un regalo entre clientes no la cambia.

5.2. Usted puede ver el Registro en Mesita en cualquier momento.

5.3. El Registro es la prueba de la Deuda, salvo que se demuestre un error. Si ve un error, avise dentro de `[____]` días. Mesita lo revisa y, si lo hay, lo corrige con un movimiento nuevo, sin borrar el anterior.

### 6. Respetar el Crédito

6.1. El Restaurante paga el Crédito con comida y bebida. Lo acepta a su valor completo, en visitas en persona, a los precios normales de su menú: los mismos que paga cualquier cliente, sin cargos extra por usar Crédito. El Crédito no paga la propina.

6.2. El Crédito no vence, no se cambia por efectivo y se gasta solo en el Restaurante. Un cliente puede regalarlo.

6.3. Mesita define las ofertas y sus Bonos. Ningún Bono de un voucher pasa de 50%. Usted decide si las activa. Un cambio se aplica a ventas nuevas, nunca al Crédito ya vendido.

6.4. El Restaurante es el vendedor. Le toca dar el servicio, emitir facturas o recibos y pagar sus impuestos.

### 7. El dinero y Stripe

7.1. El cliente paga directamente en la cuenta de Stripe conectada al Restaurante. Mesita no recibe ni guarda ese dinero, salvo su comisión.

7.2. **Solo usted puede cambiar la cuenta de Stripe.** Cambiarla no cambia este contrato ni la Deuda.

7.3. Si Stripe limita o cierra la cuenta, las ventas se detienen hasta que conecte otra. La Deuda sigue.

7.4. Los reembolsos y los contracargos salen de la cuenta de Stripe donde se hizo el cobro. Las comisiones de Stripe se rigen por el contrato entre Stripe y el titular de esa cuenta.

### 8. La comisión de Mesita

8.1. Mesita puede cobrar hasta 5% del precio de un voucher, hasta 5% de la parte de una cuenta pagada con tarjeta por Mesita, sin contar la propina, y hasta 10% del precio de una oferta de cliente (*bid*) que el Restaurante acepte. Nunca cobra sobre el Bono.

8.2. La comisión se descuenta en el momento del cobro. Los impuestos que correspondan se tratan como diga el Anexo.

8.3. Para cobrar más que eso, Mesita necesita que usted firme de nuevo.

### 9. Terminar la cuenta

9.1. Usted puede terminar la Cuenta Commerce cuando quiera. Mesita puede terminarla con `[____]` días de aviso, o de inmediato si hay fraude, datos falsos, si se deja de aceptar el Crédito o si la ley lo exige.

9.2. Terminar es definitivo. Ese día se deja de vender y de gastar Crédito, y la Deuda queda fija.

9.3. **Desde ese día usted le debe la Deuda completa a Mesita**, en una sola suma. Mesita la cobra en su propio nombre, para pagarles a los clientes.

9.4. Usted la paga dentro de `[____]` días, junto con la comisión que Stripe cobre por ese pago. No hay pagos parciales, salvo acuerdo por escrito.

9.5. Lo que usted le paga a Mesita por la Deuda cuenta como pagado a los clientes. Mesita les paga después de recibirlo. Mesita no adelanta dinero.

9.6. El Restaurante puede abrir otra Cuenta Commerce cuando la Deuda esté pagada, con un contrato nuevo.

### 10. Si no paga a tiempo

10.1. Además de la Deuda, usted debe los intereses, el cargo de cobranza y los gastos legales que diga el Anexo, dentro de lo que la ley permita.

10.2. Pasados `[____]` días sin pago, Mesita puede encargar el cobro a una agencia o a un despacho de abogados y darles los datos necesarios para cobrar. No les da datos de los clientes.

### 11. Si deja el Restaurante

11.1. Vender el Restaurante, dejar de trabajar en él, cerrarlo o borrar su cuenta de Mesita **no borra la Deuda**.

11.2. Antes de entregar el Restaurante, usted termina la Cuenta Commerce y paga la Deuda. La persona que sigue firma su propio contrato.

11.3. Otra persona puede tomar su lugar solo si ella y Mesita firman que asume la Deuda. Hasta entonces, usted sigue respondiendo.

11.4. Si usted muere, la Deuda se cobra a su sucesión como diga la ley.

### 12. Lo que usted declara

12.1. Es mayor de edad y puede obligarse legalmente.

12.2. Su identificación, su imagen y sus datos son reales y suyos.

12.3. Nadie lo obligó a firmar y entendió que responde con su patrimonio.

12.4. Su estado civil es {estado civil y régimen}. Si la ley exige que firme su cónyuge, también firma este contrato.

12.5. Avisará a Mesita si cambian sus datos de contacto.

### 13. Sus datos

13.1. Docusign verifica su identificación y su imagen. Mesita guarda el resultado, su nombre, este contrato y el certificado de firma.

13.2. Mesita usa esos datos para cumplir y cobrar este contrato y para lo que la ley exija. Los conserva mientras exista la Deuda y `[____]` años más. Lo demás está en el aviso de privacidad de Mesita: `[____]`.

### 14. Firma electrónica

14.1. Usted firma por medio de Docusign. Las partes aceptan que esa firma las obliga igual que una firma a mano.

14.2. El certificado de Docusign, con la fecha, la hora y la dirección IP, sirve como prueba de la firma.

14.3. Usted recibe una copia y puede descargarla cuando quiera.

### 15. Reglas generales

15.1. **Cambios.** Mesita puede proponer un texto nuevo, que vale cuando usted lo firma. Si no lo firma, Mesita puede detener ventas nuevas. Nada aumenta su deuda personal sin su firma, salvo las ventas de Crédito dentro del Límite.

15.2. **Avisos.** Se mandan al correo de este contrato y a la app. Los de usted van a `[____]`.

15.3. **Cesión.** Usted no puede ceder este contrato. Mesita puede ceder sus derechos avisándole.

15.4. **Si una parte no vale.** El resto sigue vigente.

15.5. **Ley, tribunales e idioma.** Son los del Anexo.

15.6. **Todo el acuerdo.** Este contrato reemplaza cualquier acuerdo anterior sobre el Crédito de este Restaurante. El Crédito ya vendido en esta cuenta se incluye en la Deuda.

### Anexo: reglas para México

| Tema | Regla |
| --- | --- |
| Ley que aplica | `[____]` |
| Tribunales | `[____]` |
| Idioma que prevalece | `[____]` |
| Días para pagar la Deuda (9.4) | `[____]` |
| Interés por pagar tarde (10.1) | `[____]` |
| Cargo de cobranza (10.1) | `[____]` |
| Gastos legales, máximo (10.1) | `[____]` |
| Firma del cónyuge (12.4) | `[____]` |
| Impuestos sobre la comisión (8.2) | `[____]` |
| Textos que exige la ley | `[____]` |

### Firmas

**Entiendo que debo personalmente todo el Crédito que los clientes tengan en este Restaurante.**

Responsable: {nombre} · {firma de Docusign} · {fecha}

Cónyuge, si aplica: {nombre} · {firma de Docusign} · {fecha}

Canzeco Inc: {nombre y cargo} · {firma de Docusign} · {fecha}
