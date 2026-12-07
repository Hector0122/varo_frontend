--
-- PostgreSQL database dump
--

\restrict PmUsad3azNjf2YhdspihGdh0g7O8JqQ6WvxyfsTB0fIIzQvjWP0MSHiEVamd2Od

-- Dumped from database version 16.13 (Homebrew)
-- Dumped by pg_dump version 16.13 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: FinancialObjectiveType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."FinancialObjectiveType" AS ENUM (
    'SAVING_GOAL',
    'DEBT_PAYOFF'
);


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: Category; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Category" (
    id text NOT NULL,
    "userId" text NOT NULL,
    name text NOT NULL,
    type text NOT NULL
);


--
-- Name: FinancialObjective; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."FinancialObjective" (
    id text NOT NULL,
    "userId" text NOT NULL,
    type public."FinancialObjectiveType" NOT NULL,
    name text NOT NULL,
    "targetAmount" numeric(65,30) NOT NULL,
    "currentAmount" numeric(65,30) DEFAULT 0 NOT NULL,
    "savingAllocation" double precision,
    "dueDate" timestamp(3) without time zone,
    "statementDay" integer,
    "nextPayment" numeric(65,30),
    "interestRate" double precision,
    "balanceDate" timestamp(3) without time zone,
    "creditLimit" numeric(65,30),
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: ObjectiveEntry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ObjectiveEntry" (
    id text NOT NULL,
    "objectiveId" text NOT NULL,
    amount numeric(65,30) NOT NULL,
    type text NOT NULL,
    note text,
    installments integer DEFAULT 1 NOT NULL,
    "purchaseDate" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "transactionId" text
);


--
-- Name: ObjectiveForecastSnapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."ObjectiveForecastSnapshot" (
    id text NOT NULL,
    "objectiveId" text NOT NULL,
    "projectedDate" timestamp(3) without time zone NOT NULL,
    "monthlyRate" numeric(65,30) NOT NULL,
    "confidenceScore" double precision NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: RecurringTransaction; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RecurringTransaction" (
    id text NOT NULL,
    "userId" text NOT NULL,
    amount numeric(65,30) NOT NULL,
    type text NOT NULL,
    category text NOT NULL,
    note text,
    frequency text NOT NULL,
    "startDate" timestamp(3) without time zone NOT NULL,
    "endDate" timestamp(3) without time zone,
    "lastGeneratedAt" timestamp(3) without time zone,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: Transaction; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."Transaction" (
    id text NOT NULL,
    "userId" text NOT NULL,
    amount numeric(65,30) NOT NULL,
    type text NOT NULL,
    category text NOT NULL,
    note text,
    date timestamp(3) without time zone NOT NULL
);


--
-- Name: User; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."User" (
    id text NOT NULL,
    email text NOT NULL,
    password text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Data for Name: Category; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Category" (id, "userId", name, type) FROM stdin;
22222222-0000-4000-8000-000000000001	11111111-0000-4000-8000-000000000001	Comida	EXPENSE
22222222-0000-4000-8000-000000000002	11111111-0000-4000-8000-000000000001	Sueldo	INCOME
22222222-0000-4000-8000-000000000003	11111111-0000-4000-8000-000000000002	Comida	EXPENSE
\.


--
-- Data for Name: FinancialObjective; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."FinancialObjective" (id, "userId", type, name, "targetAmount", "currentAmount", "savingAllocation", "dueDate", "statementDay", "nextPayment", "interestRate", "balanceDate", "creditLimit", "createdAt") FROM stdin;
44444444-0000-4000-8000-000000000001	11111111-0000-4000-8000-000000000001	DEBT_PAYOFF	Mercado Pago	10289.000000000000000000000000000000	9505.250000000000000000000000000000	\N	2026-12-07 00:00:00	27	1200.100000000000000000000000000000	\N	\N	20000.000000000000000000000000000000	2026-09-03 18:00:00.25
44444444-0000-4000-8000-000000000002	11111111-0000-4000-8000-000000000001	SAVING_GOAL	Cuenta MP	1.000000000000000000000000000000	5321.070000000000000000000000000000	100	\N	\N	\N	13.5	2026-11-30 00:00:00	\N	2026-09-04 18:00:00
44444444-0000-4000-8000-000000000003	11111111-0000-4000-8000-000000000002	SAVING_GOAL	De otro	100.000000000000000000000000000000	0.000000000000000000000000000000	\N	\N	\N	\N	\N	\N	\N	2026-09-05 18:00:00
\.


--
-- Data for Name: ObjectiveEntry; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ObjectiveEntry" (id, "objectiveId", amount, type, note, installments, "purchaseDate", "createdAt", "transactionId") FROM stdin;
55555555-0000-4000-8000-000000000001	44444444-0000-4000-8000-000000000001	289.000000000000000000000000000000	INCREASE	\N	4	2026-10-27 12:00:00	2026-12-04 19:00:00	33333333-0000-4000-8000-000000000003
55555555-0000-4000-8000-000000000002	44444444-0000-4000-8000-000000000001	500.000000000000000000000000000000	PAYMENT	pago	1	2026-11-30 19:45:10.5	2026-11-30 19:45:10.5	33333333-0000-4000-8000-000000000004
55555555-0000-4000-8000-000000000003	44444444-0000-4000-8000-000000000001	10000.000000000000000000000000000000	INCREASE	saldo inicial	1	2026-09-03 18:00:00	2026-09-03 18:00:00	\N
55555555-0000-4000-8000-000000000004	44444444-0000-4000-8000-000000000003	10.000000000000000000000000000000	ADD	\N	1	2026-09-05 18:00:00	2026-09-05 18:00:00	\N
\.


--
-- Data for Name: ObjectiveForecastSnapshot; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ObjectiveForecastSnapshot" (id, "objectiveId", "projectedDate", "monthlyRate", "confidenceScore", "createdAt") FROM stdin;
66666666-0000-4000-8000-000000000001	44444444-0000-4000-8000-000000000001	2027-06-01 00:00:00	166.666666666666666666666666666667	0.2	2026-11-30 19:45:11
66666666-0000-4000-8000-000000000002	44444444-0000-4000-8000-000000000003	2027-06-01 00:00:00	5.000000000000000000000000000000	0.2	2026-11-30 19:45:11
\.


--
-- Data for Name: RecurringTransaction; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."RecurringTransaction" (id, "userId", amount, type, category, note, frequency, "startDate", "endDate", "lastGeneratedAt", "isActive", "createdAt") FROM stdin;
77777777-0000-4000-8000-000000000001	11111111-0000-4000-8000-000000000001	8000.000000000000000000000000000000	EXPENSE	Renta	Depa	MONTHLY	2026-09-05 00:00:00	\N	2026-11-05 00:00:00	t	2026-09-01 10:00:00
77777777-0000-4000-8000-000000000002	11111111-0000-4000-8000-000000000001	199.000000000000000000000000000000	EXPENSE	Suscripciones	\N	MONTHLY	2026-10-12 00:00:00	2027-10-12 00:00:00	\N	f	2026-09-01 10:00:00
77777777-0000-4000-8000-000000000003	11111111-0000-4000-8000-000000000002	1.000000000000000000000000000000	INCOME	x	\N	WEEKLY	2026-10-12 00:00:00	\N	\N	t	2026-09-01 10:00:00
\.


--
-- Data for Name: Transaction; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Transaction" (id, "userId", amount, type, category, note, date) FROM stdin;
33333333-0000-4000-8000-000000000001	11111111-0000-4000-8000-000000000001	250.500000000000000000000000000000	EXPENSE	Comida	Tacos "El Güero"\tcon tab\nsalto, coma y \\ barra y 'comilla'	2026-11-17 12:00:00
33333333-0000-4000-8000-000000000002	11111111-0000-4000-8000-000000000001	15000.000000000000000000000000000000	INCOME	Sueldo	\N	2026-11-15 12:00:00.123
33333333-0000-4000-8000-000000000003	11111111-0000-4000-8000-000000000001	289.000000000000000000000000000000	EXPENSE	Ropa	Tarjeta: Mercado Pago	2026-10-27 12:00:00
33333333-0000-4000-8000-000000000004	11111111-0000-4000-8000-000000000001	500.000000000000000000000000000000	EXPENSE	Debt Payment	Pago: Mercado Pago	2026-11-30 19:45:10.5
33333333-0000-4000-8000-000000000005	11111111-0000-4000-8000-000000000002	99.990000000000000000000000000000	EXPENSE	Comida	de otro	2026-11-01 12:00:00
\.


--
-- Data for Name: User; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."User" (id, email, password, "createdAt") FROM stdin;
11111111-0000-4000-8000-000000000001	yo@example.com	$2a$10$hashfalsohashfalsohashfalsohashfalsohashfalsohashfa	2026-09-01 10:00:00
11111111-0000-4000-8000-000000000002	otro@example.com	$2a$10$otrohashotrohashotrohashotrohashotrohashotrohashotr	2026-09-02 10:00:00
\.


--
-- Name: Category Category_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Category"
    ADD CONSTRAINT "Category_pkey" PRIMARY KEY (id);


--
-- Name: FinancialObjective FinancialObjective_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FinancialObjective"
    ADD CONSTRAINT "FinancialObjective_pkey" PRIMARY KEY (id);


--
-- Name: ObjectiveEntry ObjectiveEntry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ObjectiveEntry"
    ADD CONSTRAINT "ObjectiveEntry_pkey" PRIMARY KEY (id);


--
-- Name: ObjectiveForecastSnapshot ObjectiveForecastSnapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ObjectiveForecastSnapshot"
    ADD CONSTRAINT "ObjectiveForecastSnapshot_pkey" PRIMARY KEY (id);


--
-- Name: RecurringTransaction RecurringTransaction_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringTransaction"
    ADD CONSTRAINT "RecurringTransaction_pkey" PRIMARY KEY (id);


--
-- Name: Transaction Transaction_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Transaction"
    ADD CONSTRAINT "Transaction_pkey" PRIMARY KEY (id);


--
-- Name: User User_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."User"
    ADD CONSTRAINT "User_pkey" PRIMARY KEY (id);


--
-- Name: Category_userId_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "Category_userId_name_key" ON public."Category" USING btree ("userId", name);


--
-- Name: ObjectiveEntry_transactionId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "ObjectiveEntry_transactionId_key" ON public."ObjectiveEntry" USING btree ("transactionId");


--
-- Name: User_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "User_email_key" ON public."User" USING btree (email);


--
-- Name: Category Category_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Category"
    ADD CONSTRAINT "Category_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: FinancialObjective FinancialObjective_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."FinancialObjective"
    ADD CONSTRAINT "FinancialObjective_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ObjectiveEntry ObjectiveEntry_objectiveId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ObjectiveEntry"
    ADD CONSTRAINT "ObjectiveEntry_objectiveId_fkey" FOREIGN KEY ("objectiveId") REFERENCES public."FinancialObjective"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: ObjectiveEntry ObjectiveEntry_transactionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ObjectiveEntry"
    ADD CONSTRAINT "ObjectiveEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES public."Transaction"(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: ObjectiveForecastSnapshot ObjectiveForecastSnapshot_objectiveId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."ObjectiveForecastSnapshot"
    ADD CONSTRAINT "ObjectiveForecastSnapshot_objectiveId_fkey" FOREIGN KEY ("objectiveId") REFERENCES public."FinancialObjective"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: RecurringTransaction RecurringTransaction_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RecurringTransaction"
    ADD CONSTRAINT "RecurringTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: Transaction Transaction_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."Transaction"
    ADD CONSTRAINT "Transaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- PostgreSQL database dump complete
--

\unrestrict PmUsad3azNjf2YhdspihGdh0g7O8JqQ6WvxyfsTB0fIIzQvjWP0MSHiEVamd2Od

