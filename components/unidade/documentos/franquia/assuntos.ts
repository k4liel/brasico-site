// O guia da casa: o mesmo texto do Guia da abertura de João Pessoa, com os papéis no lugar dos nomes.
// Repositório público: nenhum nome de pessoa, telefone ou dado da empresa aqui.

/** nome, explicação, modelos de documento (códigos separados por espaço) e quem faz */
export type Passo = [nome: string, texto: string, docs: string, quem: string];
export type Bloco = { titulo: string; texto?: string; itens?: string[]; docs?: string; nota?: string };
export type Assunto = {
  id: string; grupo: string; titulo: string; resumo: string; quando?: string; aviso?: string;
  /** setor, parte e o que o botão diz */
  abrir?: [setor: string, parte: string, rotulo: string];
  passos?: Passo[]; blocos?: Bloco[];
};

export const GUIA: Assunto[] = [
  { id: "caminho", grupo: "Comece por aqui", titulo: "O caminho de cada pessoa", resumo: "Da vaga à saída: o que acontece em cada momento e onde registrar.", blocos: [
    { titulo: "1. Entrada", itens: ["Vaga aprovada", "Documentos e ASO", "eSocial e contrato", "Benefícios, uniforme e EPI"], nota: "Equipe, em Pessoas" },
    { titulo: "2. Primeiros dias", itens: ["Integração", "Regras e confidencialidade", "Acompanhamento da experiência"], nota: "Equipe, em Desenvolvimento" },
    { titulo: "3. Dia a dia", itens: ["Checklists do dia, da semana e do mês", "Ponto e ausências", "Benefícios e folha do mês", "Feedback a cada 15 dias"], nota: "Dia a dia, RH e DP, Desenvolvimento" },
    { titulo: "4. Mudanças e saída", itens: ["Férias e afastamentos", "Ocorrências", "Desligamento e devoluções"], nota: "Equipe, em RH e DP" },
  ], aviso: "O que fica pendente em qualquer etapa vira pendência, com dono, prazo e próxima ação." },
  { id: "regras", grupo: "Comece por aqui", titulo: "Regras que valem para tudo", resumo: "Seis cuidados que evitam problema depois.", blocos: [{ titulo: "Sempre", itens: [
    "Ninguém começa sem ASO e sem registro no eSocial.",
    "Nada de datas retroativas: registre a data real em que aconteceu.",
    "CPF, dados bancários e salário não ficam no sistema, só na via impressa guardada pelo DP.",
    "Documento assinado não muda. Se precisar corrigir, crie uma nova versão.",
    "Checklist só fecha sem item obrigatório pendente.",
    "“Não observado” não é nota zero, e nenhuma nota decide sozinha sobre contratação, salário ou desligamento.",
  ] }] },
  { id: "momentos", grupo: "Comece por aqui", titulo: "Documentos por momento", resumo: "Quais modelos cada momento pede.", abrir: ["documentos", "modelos", "Abrir Documentos"], blocos: [
    { titulo: "Antes de contratar", docs: "F03 F02" }, { titulo: "Na admissão", docs: "F04 F05 F06 F07 F33 F38" }, { titulo: "Benefícios, uniforme e EPI", docs: "F08 F09 F10 F17 F18" },
    { titulo: "Na integração", docs: "F14 F15 F16 F35" }, { titulo: "Todo dia", docs: "F19" }, { titulo: "Todo mês", docs: "F29 F13 F11 F30" }, { titulo: "Quando acontece", docs: "F22 F26 F24 F25 F28 F23 F34" },
    { titulo: "Desenvolvimento", docs: "F21 F39 F43 F44 F40 F41 F42 F20" }, { titulo: "Na saída", docs: "F27 F36" }, { titulo: "Unidade e franquia", docs: "F01 F02 F31 F12 F37 F32" },
  ] },
  { id: "papeis", grupo: "Comece por aqui", titulo: "Quem faz o quê", resumo: "O papel de cada um na casa.", blocos: [
    { titulo: "Gerente", texto: "Opera a rotina da unidade: admissões, checklists, feedbacks, pendências e documentos.", nota: "Notas de compra e CMV ficam com os donos." },
    { titulo: "Donos da franquia", texto: "Acompanham, aprovam e decidem o que depende dos proprietários.", nota: "Veem e aprovam tudo da unidade." },
    { titulo: "Chefes de cozinha e de bar", texto: "Contam o estoque da sua área, lançam as perdas e cuidam dos utensílios." },
    { titulo: "RH / DP (contabilidade)", texto: "Confere condições, faz o registro no eSocial, revisa contratos e fecha a folha." },
    { titulo: "Gestão da franquia", texto: "Acompanha a abertura e os padrões da marca." },
    { titulo: "Clínica e SST", texto: "Emitem ASO, PGR, PCMSO e indicam os EPIs.", nota: "Não entram no sistema: a unidade registra onde estão os documentos." },
  ] },
  { id: "admissao", grupo: "RH e DP", titulo: "Admissão de uma pessoa", resumo: "Do sim à vaga até a pessoa liberada para trabalhar, com tudo registrado.", quando: "A cada contratação", abrir: ["equipe", "pessoas", "Abrir Pessoas"], aviso: "Ninguém começa a trabalhar sem ASO e sem registro no eSocial. Se alguém já trabalha com pendência, registre a situação real e regularize, sem datas retroativas.", passos: [
    ["Aprovar a vaga e as condições", "Confirme função, setor, jornada e condições antes de prometer salário, benefício ou data.", "F03 F02", "Gerente, com aprovação dos responsáveis e conferência do DP"],
    ["Cadastro e documentos", "Preencha a ficha cadastral e reúna os documentos pessoais. Colete só o necessário.", "F04 F05", "Gerente; ficha guardada só pelo DP"],
    ["Exame admissional (ASO)", "Agende na clínica. O ASO precisa estar pronto antes do primeiro dia.", "", "Gerente e clínica"],
    ["Registro no eSocial", "O DP envia a admissão e informa o protocolo. Confira se foi aceito antes do início real.", "", "DP / contabilidade"],
    ["Contrato e termos", "O DP revisa a minuta; depois a pessoa assina. Experiência: até 90 dias, com uma prorrogação. Vigias em 12x36 só com acordo próprio.", "F06 F07 F33 F38", "DP revisa; gerente colhe as assinaturas"],
    ["Benefícios, uniforme e EPI", "Declaração de vale-transporte, comprovantes de benefício, entrega de uniforme e EPI com recibo.", "F08 F09 F10 F17 F18", "Gerente"],
    ["Integração", "Boas-vindas, regras da casa, privacidade e confidencialidade. Uso de imagem é facultativo.", "F14 F15 F16 F35", "Gerente"],
    ["Acessos e conferência final", "Ponto e acessos liberados; confira os passos anteriores e libere para começar.", "F05", "Gerente"],
  ] },
  { id: "jornada", grupo: "RH e DP", titulo: "Ponto, escala e ausências", resumo: "Garantir que o ponto bate com a escala e que toda ausência tem registro.", quando: "Todo dia", abrir: ["equipe", "rh-dp", "Abrir RH e DP"], aviso: "O sistema não substitui o relógio de ponto: ele organiza a conferência e as ocorrências.", passos: [
    ["Conferir o ponto do dia", "Abra o checklist diário de ponto e ausências e marque item por item.", "F19", "Gerente"],
    ["Registrar ocorrência ou troca de escala", "Use o registro de ocorrência. O registro original do ponto nunca é apagado.", "F19", "Gerente"],
    ["Ausência com documento médico", "Registre a entrega do documento. Não anote diagnóstico.", "F22", "Gerente; documento guardado só pelo DP"],
    ["Jornada 12x36", "Só com acordo individual revisado.", "F33", "DP"],
  ] },
  { id: "beneficios", grupo: "RH e DP", titulo: "Benefícios", resumo: "Entregar o que cada pessoa tem direito e guardar o comprovante.", quando: "Todo mês", abrir: ["equipe", "rh-dp", "Abrir RH e DP"], aviso: "Valores e regras de benefícios seguem o que o DP e a convenção coletiva confirmarem. O sistema não inventa valores.", passos: [
    ["Conferir quem recebe", "Declaração de necessidade de vale-transporte atualizada.", "F08", "Gerente e DP"],
    ["Entregar e comprovar", "Comprovante de vale-transporte e de alimentação ou refeição.", "F09 F10", "Gerente"],
    ["Fechar o mês", "Checklist mensal de fornecimento de benefícios.", "", "Gerente"],
  ] },
  { id: "uniformes", grupo: "RH e DP", titulo: "Uniformes e EPI", resumo: "Saber o que cada pessoa recebeu e o que precisa devolver.", quando: "Na admissão e todo mês", abrir: ["equipe", "rh-dp", "Abrir RH e DP"], aviso: "O recibo de uniforme não substitui o registro de EPI.", passos: [
    ["Entregar uniforme", "Registre a entrega com recibo assinado.", "F17", "Gerente"],
    ["Entregar EPI", "EPI indicado por SST, com orientação de uso e assinatura.", "F18", "Gerente"],
    ["Conferir no mês", "Checklist mensal de uniformes e EPI.", "", "Gerente"],
    ["Devolver na saída", "Entra no checklist de desligamento.", "F27", "Gerente"],
  ] },
  { id: "folha", grupo: "RH e DP", titulo: "Folha e pagamentos", resumo: "Levar ao DP as ocorrências certas e guardar o comprovante de cada pagamento.", quando: "Todo mês", abrir: ["equipe", "rh-dp", "Abrir RH e DP"], aviso: "Salário e dados bancários não ficam no sistema. Só perfis autorizados veem esta parte.", passos: [
    ["Fechar as ocorrências do mês", "Checklist mensal de fechamento: faltas, trocas, extras e ausências.", "F29", "Gerente"],
    ["Enviar ao DP e conferir a prévia", "Registre data de envio, protocolo e as divergências resolvidas.", "F29", "Gerente e DP"],
    ["Pagamento e holerite", "Protocolo de entrega do holerite.", "F13", "DP / financeiro"],
    ["Adiantamentos, diárias e gorjetas", "Adiantamento com recibo; diária pedida antes do serviço; gorjeta só com regra validada.", "F11 F24 F25 F30", "Gerente e DP"],
  ] },
  { id: "ferias", grupo: "RH e DP", titulo: "Férias e afastamentos", resumo: "Programar férias com antecedência e registrar afastamentos sem expor dados de saúde.", quando: "Quando acontece", abrir: ["equipe", "rh-dp", "Abrir RH e DP"], passos: [
    ["Pedir e programar férias", "Solicitação com período e aprovação.", "F26", "Pessoa, gerente e DP"],
    ["Preparar a saída de férias", "Checklist de preparação de férias.", "", "Gerente"],
    ["Registrar afastamento", "Protocolo do documento, sem diagnóstico.", "F22", "DP"],
  ] },
  { id: "desligamento", grupo: "RH e DP", titulo: "Desligamento", resumo: "Encerrar o contrato com tudo conferido e devolvido.", quando: "Quando acontece", abrir: ["equipe", "rh-dp", "Abrir RH e DP"], aviso: "Nunca condicione o pagamento à devolução de bens.", passos: [
    ["Confirmar com o DP", "Motivo, modalidade e datas definidos pelo DP antes de comunicar.", "F36", "DP e responsáveis"],
    ["Comunicar", "Comunicação de encerramento (minuta revisada).", "F36", "Gerente"],
    ["Devoluções e conferência", "Checklist de desligamento: uniforme, EPI, acessos e documentos.", "F27", "Gerente"],
  ] },
  { id: "sst", grupo: "RH e DP", titulo: "Saúde e segurança", resumo: "Acompanhar os documentos de saúde e segurança e registrar qualquer acidente.", quando: "Sempre", abrir: ["equipe", "rh-dp", "Abrir RH e DP"], aviso: "O registro interno não substitui a CAT. Prontuários não ficam com a gerência.", passos: [
    ["Documentos obrigatórios", "ASO, PGR e PCMSO são emitidos por profissionais habilitados. O sistema acompanha validade e onde estão.", "", "Clínica / SST"],
    ["Acidente ou incidente", "Registre o que aconteceu e avise o DP.", "F28", "Gerente e DP"],
  ] },
  { id: "integracao", grupo: "Gestão de pessoas", titulo: "Integração e experiência", resumo: "Receber bem quem chega e acompanhar os primeiros 90 dias.", quando: "Primeiros dias e período de experiência", abrir: ["equipe", "desenvolvimento", "Abrir Desenvolvimento"], aviso: "O acompanhamento de experiência não comunica desligamento.", passos: [
    ["Integração", "Orientações, regras, privacidade e confidencialidade, com recebimento assinado.", "F14 F15 F16", "Gerente"],
    ["Uso de imagem", "Só se a pessoa quiser. A recusa não prejudica.", "F35", "Gerente"],
    ["Acompanhar a experiência", "Registre como a pessoa está indo antes do fim da experiência.", "F21", "Gerente"],
  ] },
  { id: "feedback", grupo: "Gestão de pessoas", titulo: "Feedback quinzenal", resumo: "Uma conversa curta a cada 15 dias com cada pessoa, com o combinado registrado.", quando: "A cada 15 dias", abrir: ["equipe", "desenvolvimento", "Abrir Desenvolvimento"], aviso: "Assinar o registro é ciência, não concordância. O feedback só fecha quando as ações combinadas forem concluídas.", passos: [
    ["Preparar", "Antes da conversa, anote fatos e exemplos. A preparação é privada.", "", "Gerente"],
    ["Conversar e registrar", "Siga o roteiro e registre o que foi conversado.", "F39", "Gerente e a pessoa"],
    ["Combinar ações", "Cada combinado vira ação com prazo e aparece na rotina.", "F43", "Gerente"],
    ["Reconhecer", "Registre também o que a pessoa fez bem.", "F44", "Gerente"],
  ] },
  { id: "avaliacao", grupo: "Gestão de pessoas", titulo: "Avaliação por função", resumo: "Ver a evolução de cada pessoa com critérios da própria função.", quando: "Ao fim da experiência e periodicamente", abrir: ["equipe", "desenvolvimento", "Abrir Desenvolvimento"], aviso: "“Não observado” não é zero. Avaliação incompleta aparece como incompleta. Nenhuma nota decide sozinha contratação, salário ou desligamento.", passos: [
    ["Autoavaliação", "A pessoa responde primeiro.", "F41", "Pessoa"],
    ["Avaliação do gestor", "Uma nota por critério; use “não observado” quando não viu.", "F40", "Gerente"],
    ["Plano de desenvolvimento", "O que precisa melhorar vira plano com prazo e evidência.", "F42", "Gerente e a pessoa"],
  ] },
  { id: "treinamentos", grupo: "Gestão de pessoas", titulo: "Treinamentos", resumo: "Registrar quem foi treinado, em quê e quando.", quando: "Sempre que houver", abrir: ["equipe", "desenvolvimento", "Abrir Desenvolvimento"], passos: [
    ["Registrar o treinamento", "Tema, data, quem conduziu e lista de presença.", "F20", "Gerente"],
  ] },
  { id: "conduta", grupo: "Gestão de pessoas", titulo: "Ocorrências de conduta", resumo: "Apurar com cuidado antes de qualquer medida.", quando: "Quando acontece", abrir: ["documentos", "modelos", "Abrir Documentos"], aviso: "Documentos restritos: ficam só com o DP.", passos: [
    ["Registrar e apurar", "Fatos, testemunhas e versão da pessoa.", "F23", "Gerente e DP"],
    ["Medida, se houver", "Só depois da apuração e da validação do DP / jurídico.", "F34", "DP / jurídico"],
  ] },
  { id: "checklists", grupo: "Rotinas administrativas", titulo: "Checklists da rotina", resumo: "Fazer a rotina do dia, da semana e do mês sem esquecer nada.", quando: "Todo dia, semana, quinzena e mês", abrir: ["dia", "checklists", "Abrir Checklists"], passos: [
    ["Abrir o checklist", "Os checklists aparecem sozinhos a partir da data de início da rotina.", "", "Responsável do checklist"],
    ["Marcar cada item", "Verificado, desvio ou não se aplica (com justificativa).", "", "Responsável do checklist"],
    ["Tratar os desvios", "Cada desvio vira pendência corretiva com responsável e prazo.", "", "Gerente"],
    ["Concluir", "Só fecha sem item obrigatório pendente. Exceção precisa de aprovação de outra pessoa.", "", "Responsável e conferente"],
  ] },
  { id: "pendencias", grupo: "Rotinas administrativas", titulo: "Pendências", resumo: "Tudo o que falta fazer, com dono e prazo, num lugar só.", quando: "Sempre", abrir: ["dia", "pendencias", "Abrir Pendências"], passos: [
    ["Criar", "Assunto, responsável, prazo e próxima ação.", "", "Quem viu a falta"],
    ["Acompanhar", "Mude a situação conforme a tarefa anda.", "", "Responsável"],
    ["Concluir", "Informe a evidência ou o resultado.", "", "Responsável"],
  ] },
  { id: "documentos", grupo: "Rotinas administrativas", titulo: "Documentos", resumo: "Preencher, imprimir, assinar e guardar os documentos certos.", quando: "Sempre que um processo pedir", abrir: ["documentos", "modelos", "Abrir Documentos"], passos: [
    ["Escolher o modelo", "Os modelos são separados por assunto (F01 a F44).", "", "Gerente"],
    ["Preencher", "O documento já sai com o nome da pessoa.", "", "Gerente"],
    ["Revisar", "Contratos e comunicações passam pelo DP antes da assinatura.", "", "DP"],
    ["Imprimir e assinar", "CPF, banco e salário são preenchidos só na via impressa.", "", "Gerente e a pessoa"],
    ["Registrar a via assinada", "Diga onde está guardada. Documento assinado não muda: crie uma nova versão.", "", "Gerente"],
  ] },
  { id: "unidade", grupo: "Rotinas administrativas", titulo: "Organização da unidade", resumo: "Deixar claro o que existe, quem decide e quem são os prestadores.", quando: "Na abertura e quando mudar", abrir: ["casa", "fornecedores", "Abrir Fornecedores"], aviso: "Ausência de limite definido não autoriza assumir compromisso.", passos: [
    ["Inventário documental", "O gerente confere o que existe e anota o que falta.", "F01", "Gerente"],
    ["Enquadramento e regras", "Validado pela contabilidade / DP.", "F02", "DP"],
    ["Quem aprova o quê", "Política de alçadas e responsáveis.", "F31", "Responsáveis"],
    ["Despesas e prestadores", "Prestação de contas e contratos de serviço.", "F12 F37", "Gerente e responsáveis"],
  ] },
  { id: "licencas", grupo: "Rotinas administrativas", titulo: "Licenças para funcionar", resumo: "Manter em dia os documentos que permitem o restaurante abrir as portas.", quando: "Acompanhar todo mês", abrir: ["casa", "ficha", "Abrir Licenças"], aviso: "O alvará provisório é do funcionamento da empresa, não regulariza o imóvel.", passos: [
    ["Conferir a situação", "Alvará, Corpo de Bombeiros, licença ambiental (LO) e licença sanitária: cada um com situação, validade e responsável.", "", "Gerente e donos"],
    ["Registrar cada documento novo", "Ao receber um documento, preencha número, emissão, validade e onde está o arquivo.", "", "Gerente"],
    ["Pedir a renovação no prazo", "Use a data de “pedir renovação até”. O Corpo de Bombeiros pede a renovação 30 dias antes do vencimento.", "", "Responsável de cada licença"],
    ["Deixar exposto no local", "Alvará e auto de conformidade do Bombeiro ficam em local visível.", "", "Gerente"],
  ] },
  { id: "franquia", grupo: "Rotinas administrativas", titulo: "Padrões da franquia", resumo: "Receber os padrões da marca e verificar todo mês.", quando: "Todo mês", abrir: ["documentos", "franquia", "Abrir Manuais"], passos: [
    ["Receber os padrões", "Registro de entrega e plano de ação.", "F32", "Gestão da franquia e gerente"],
    ["Verificar no mês", "Checklist mensal de padrões da marca.", "", "Gerente"],
  ] },
];
