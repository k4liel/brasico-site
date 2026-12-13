-- escala_dados com memória própria para ordenar (13/12/2026): a leitura da escala levava em média 0,6 s, mas ordenava
-- em arquivo temporário (work_mem do banco = 2 MB) e, com o banco ocupado (9h, 17h e 19h de 13/12), passava dos 8 s
-- e era cancelada: líderes como o Jackson (Ponta Negra) viam "O banco está ocupado e a escala não carregou".
alter function public.escala_dados(date, date) set work_mem = '16MB';
