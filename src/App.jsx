import { useState, useEffect } from 'react'
import { ref, onValue, set, push, update } from 'firebase/database'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { auth, db } from './firebase'
import { TIMES, JOGADORES, GOLEIROS, RODADAS, TABS, TIMES_INCOMPLETOS, REGRAS, MATA_MATA } from './data'

// Admin entra só com conta do Firebase Authentication (e-mail e senha).
// Não existe mais PIN no código: as regras do banco só aceitam escrita de quem está logado.

export default function App() {
  const [tab, setTab] = useState(0)
  const [resultados, setResultados] = useState({})
  const [gols, setGols] = useState({})
  const [assistencias, setAssistencias] = useState({})
  const [mvps, setMvps] = useState({})
  const [sumulas, setSumulas] = useState({})
  const [votacoes, setVotacoes] = useState({})
  const [modalJogo, setModalJogo] = useState(null)
  const [modalVotacao, setModalVotacao] = useState(null)
  const [formGol, setFormGol] = useState({ jogador: "", assistencia: "" })
  const [golsPartida, setGolsPartida] = useState([])
  const [placar, setPlacar] = useState({ casa: "", fora: "" })
  const [mvpSelecionado, setMvpSelecionado] = useState("")
  const [sumulaObservacoes, setSumulaObservacoes] = useState("")
  const [cartoesPartida, setCartoesPartida] = useState([])
  const [formCartao, setFormCartao] = useState({ jogador: "", tipo: "amarelo" })
  const [ocorrenciasPartida, setOcorrenciasPartida] = useState([])
  const [novaOcorrencia, setNovaOcorrencia] = useState("")
  const [timeSelecionado, setTimeSelecionado] = useState(1)
  const [jogadorSelecionado, setJogadorSelecionado] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [adminModo, setAdminModo] = useState(null)
  const [authUser, setAuthUser] = useState(null)
  const [adminEmail, setAdminEmail] = useState("")
  const [senhaInput, setSenhaInput] = useState("")
  const [authError, setAuthError] = useState("")
  const [cpfVotacao, setCpfVotacao] = useState("")
  const [notasVotacao, setNotasVotacao] = useState({})
  const [votoErro, setVotoErro] = useState("")
  const [votoLinkAberto, setVotoLinkAberto] = useState("")
  const [loading, setLoading] = useState(true)
  const [fotos, setFotos] = useState({})
  const [novaFotoUrl, setNovaFotoUrl] = useState("")
  const [novaFotoLegenda, setNovaFotoLegenda] = useState("")
  const [rodadaFotoSelecionada, setRodadaFotoSelecionada] = useState(1)
  const [aviso, setAviso] = useState(null)

  const mostrarAviso = (texto, tipo = "info") => {
    setAviso({ texto, tipo })
    window.setTimeout(() => setAviso(null), 4500)
  }

  // ── carregar dados do Firebase em tempo real ──
  useEffect(() => {
    const carregados = new Set()
    const refs = [
      { key: 'resultados', setter: setResultados },
      { key: 'gols', setter: setGols },
      { key: 'assistencias', setter: setAssistencias },
      { key: 'mvps', setter: setMvps },
      { key: 'sumulas', setter: setSumulas },
      { key: 'votacoes', setter: setVotacoes },
      { key: 'fotos', setter: setFotos },
    ]
    const unsubs = refs.map(({ key, setter }) =>
      onValue(ref(db, key), snap => {
        setter(snap.val() || {})
        carregados.add(key)
        if (carregados.size === refs.length) setLoading(false)
      }, () => {
        carregados.add(key)
        if (carregados.size === refs.length) setLoading(false)
      })
    )
    return () => unsubs.forEach(u => u())
  }, [])

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, user => {
      setAuthUser(user)
      if (user) {
        setIsAdmin(true)
        setAdminModo("firebase")
        setAuthError("")
        return
      }

      setAdminModo(modo => {
        if (modo === "firebase") {
          setIsAdmin(false)
          return null
        }
        return modo
      })
    })

    return unsubscribe
  }, [])

  const getTimeByNome = (nome) => TIMES.find(t => t.nome === nome)
  const getTimeDoJogador = (nome, rodada = null) => {
    const jogador = JOGADORES.find(j => j.nome === nome)
    if (!jogador) return ""
    if (rodada && jogador.aPartirRodada && rodada < jogador.aPartirRodada) {
      return jogador.timeAnterior ?? jogador.time ?? ""
    }
    return jogador.time ?? ""
  }
  const getJogadoresDoTimeNaRodada = (timeNome, rodada, incluirGoleiro = true) => {
    const time = getTimeByNome(timeNome)
    if (!time) return []
    const linha = JOGADORES.filter(j => !j.semTimeFixo && getTimeDoJogador(j.nome, rodada) === time.id)
    const goleiro = JOGADORES.find(j => j.nome === GOLEIROS[time.id])
    return incluirGoleiro && goleiro && !linha.some(j => j.nome === goleiro.nome) ? [...linha, goleiro] : linha
  }
  const getJogadoresDaPartida = (casa, fora, rodada) => {
    const jogadores = [
      ...getJogadoresDoTimeNaRodada(casa, rodada),
      ...getJogadoresDoTimeNaRodada(fora, rodada),
    ]
    return jogadores.filter((j, idx, arr) => arr.findIndex(item => item.nome === j.nome) === idx)
  }
  const contarGolsPorTime = (lista, casaNome, foraNome) => {
    const casaId = getTimeByNome(casaNome)?.id
    const foraId = getTimeByNome(foraNome)?.id
    const total = { casa: 0, fora: 0 }

    lista.forEach(g => {
      if (g.time === casaId) total.casa++
      if (g.time === foraId) total.fora++
    })

    return { casa: String(total.casa), fora: String(total.fora) }
  }

  const calcClassificacao = () => {
    const tabela = TIMES.map(t => ({ ...t, pts: 0, j: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0, sg: 0 }))
    Object.values(resultados).forEach(r => {
      if (r?.placar) {
        const casa = tabela.find(t => t.nome === r.casa)
        const fora = tabela.find(t => t.nome === r.fora)
        if (!casa || !fora) return
        const gc = parseInt(r.placar.casa) || 0
        const gf = parseInt(r.placar.fora) || 0
        casa.j++; fora.j++
        casa.gp += gc; casa.gc += gf
        fora.gp += gf; fora.gc += gc
        casa.sg = casa.gp - casa.gc
        fora.sg = fora.gp - fora.gc
        if (gc > gf) { casa.v++; casa.pts += 3; fora.d++ }
        else if (gc < gf) { fora.v++; fora.pts += 3; casa.d++ }
        else { casa.e++; fora.e++; casa.pts++; fora.pts++ }
      }
    })
    return tabela.sort((a, b) => b.pts - a.pts || b.sg - a.sg || b.gp - a.gp)
  }

  const calcArtilheiros = () => {
    const art = {}
    Object.values(gols).forEach(lista => {
      if (!Array.isArray(lista)) return
      lista.forEach(g => {
        if (!art[g.jogador]) art[g.jogador] = { gols: 0, time: g.time }
        art[g.jogador].gols++
      })
    })
    return Object.entries(art).map(([nome, d]) => ({ nome, ...d })).sort((a, b) => b.gols - a.gols)
  }

  const calcAssistencias = () => {
    const ass = {}
    Object.values(assistencias).forEach(lista => {
      if (!Array.isArray(lista)) return
      lista.forEach(a => {
        if (a?.jogador) {
          if (!ass[a.jogador]) ass[a.jogador] = { assists: 0, time: a.time }
          ass[a.jogador].assists++
        }
      })
    })
    return Object.entries(ass).map(([nome, d]) => ({ nome, ...d })).sort((a, b) => b.assists - a.assists)
  }

  const calcMvps = () => {
    const mv = {}
    Object.values(mvps).forEach(m => {
      if (m) {
        if (!mv[m]) mv[m] = { count: 0, time: JOGADORES.find(j => j.nome === m)?.time }
        mv[m].count++
      }
    })
    return Object.entries(mv).map(([nome, d]) => ({ nome, ...d })).sort((a, b) => b.count - a.count)
  }

  const getNotasDoVoto = (voto) => {
    const notas = voto?.notas
    if (Array.isArray(notas)) {
      return notas
        .filter(n => n?.jogador)
        .map(n => [n.jogador, n.nota])
    }
    return Object.entries(notas || {})
  }

  // Votos públicos ficam em votacoes/<jogo>/notas, sem nenhum dado do CPF.
  // votacoes/<jogo>/votos é o formato antigo (chave derivada do CPF) e some depois da migração.
  const getVotosDaVotacao = (votacao) => [
    ...Object.values(votacao?.votos || {}),
    ...Object.values(votacao?.notas || {}),
  ]

  const contarVotosAntigos = () =>
    Object.values(votacoes).reduce((total, v) => total + Object.keys(v?.votos || {}).length, 0)

  const calcMediasVotacao = (key) => {
    const votos = getVotosDaVotacao(votacoes[key])
    const notas = {}
    votos.forEach(voto => {
      getNotasDoVoto(voto).forEach(([nome, nota]) => {
        const valor = Number(nota)
        if (!Number.isFinite(valor)) return
        if (!notas[nome]) notas[nome] = { total: 0, votos: 0 }
        notas[nome].total += valor
        notas[nome].votos += 1
      })
    })
    return Object.entries(notas)
      .map(([nome, d]) => ({ nome, media: d.total / d.votos, votos: d.votos }))
      .sort((a, b) => b.media - a.media || b.votos - a.votos)
  }

  const calcNotasGerais = () => {
    const notas = {}
    Object.entries(votacoes).forEach(([key, votacao]) => {
      getVotosDaVotacao(votacao).forEach(voto => {
        getNotasDoVoto(voto).forEach(([nome, nota]) => {
          const valor = Number(nota)
          if (!Number.isFinite(valor)) return
          if (!notas[nome]) notas[nome] = { total: 0, votos: 0, jogos: new Set() }
          notas[nome].total += valor
          notas[nome].votos += 1
          notas[nome].jogos.add(key)
        })
      })
    })
    return Object.entries(notas)
      .map(([nome, d]) => ({ nome, media: d.total / d.votos, jogos: d.jogos.size, votos: d.votos }))
      .sort((a, b) => b.media - a.media || b.votos - a.votos)
  }

  const getMvpAutomatico = (key) => calcMediasVotacao(key)[0]?.nome || ""

  const abrirModal = (rodada, jogoIdx, casa, fora) => {
    if (!isAdmin) return
    const key = `${rodada}-${jogoIdx}`
    const r = resultados[key] || {}
    const sumulaAtual = sumulas[key] || {}
    const golsSalvos = Array.isArray(gols[key]) ? gols[key] : []
    const assistenciasSalvas = Array.isArray(assistencias[key]) ? assistencias[key] : []
    const golsComAssistencias = golsSalvos.map((g, i) => ({
      ...g,
      assistencia: g.assistencia || assistenciasSalvas[i]?.jogador || "",
      assistenciaTime: g.assistenciaTime || assistenciasSalvas[i]?.time || getTimeDoJogador(assistenciasSalvas[i]?.jogador, rodada) || "",
    }))
    setModalJogo({ key, rodada, jogoIdx, casa, fora })
    setPlacar({ casa: r.placar?.casa || "", fora: r.placar?.fora || "" })
    setGolsPartida(golsComAssistencias)
    setMvpSelecionado(mvps[key] || "")
    setSumulaObservacoes(sumulas[key]?.observacoes || "")
    setCartoesPartida(Array.isArray(sumulaAtual.cartoes) ? sumulaAtual.cartoes : [])
    setOcorrenciasPartida(Array.isArray(sumulaAtual.ocorrencias) ? sumulaAtual.ocorrencias : [])
    setNovaOcorrencia("")
    setFormCartao({ jogador: "", tipo: "amarelo" })
    setFormGol({ jogador: "", assistencia: "" })
  }

  const salvarGol = () => {
    if (!formGol.jogador || !modalJogo) return
    const novoGol = {
      jogador: formGol.jogador,
      time: getTimeDoJogador(formGol.jogador, modalJogo.rodada),
      assistencia: formGol.assistencia || "",
      assistenciaTime: formGol.assistencia ? getTimeDoJogador(formGol.assistencia, modalJogo.rodada) : "",
    }
    const novosGols = [...golsPartida, novoGol]
    setGolsPartida(novosGols)
    setPlacar(contarGolsPorTime(novosGols, modalJogo.casa, modalJogo.fora))
    setFormGol({ jogador: "", assistencia: "" })
  }

  const removerGol = (idxGol) => {
    if (!modalJogo) return
    const novosGols = golsPartida.filter((_, idx) => idx !== idxGol)
    setGolsPartida(novosGols)
    setPlacar(contarGolsPorTime(novosGols, modalJogo.casa, modalJogo.fora))
  }

  const adicionarCartao = () => {
    if (!formCartao.jogador) return
    setCartoesPartida(prev => [
      ...prev,
      { jogador: formCartao.jogador, time: getTimeDoJogador(formCartao.jogador, modalJogo?.rodada), tipo: formCartao.tipo }
    ])
    setFormCartao({ jogador: "", tipo: "amarelo" })
  }

  const removerCartao = (idxCartao) => {
    setCartoesPartida(prev => prev.filter((_, idx) => idx !== idxCartao))
  }

  const adicionarOcorrencia = (texto = novaOcorrencia) => {
    const ocorrencia = texto.trim()
    if (!ocorrencia) return
    setOcorrenciasPartida(prev => [...prev, ocorrencia])
    setNovaOcorrencia("")
  }

  const removerOcorrencia = (idxOcorrencia) => {
    setOcorrenciasPartida(prev => prev.filter((_, idx) => idx !== idxOcorrencia))
  }

  const validarSumula = (placarFinal, golsNormalizados, mvpFinal) => {
    const avisos = []
    const placarPorGols = contarGolsPorTime(golsNormalizados, modalJogo.casa, modalJogo.fora)
    const placarDiferente =
      String(placarFinal.casa) !== String(placarPorGols.casa) ||
      String(placarFinal.fora) !== String(placarPorGols.fora)

    if (placarDiferente) {
      avisos.push(`O placar informado (${placarFinal.casa} x ${placarFinal.fora}) não bate com os gols lançados (${placarPorGols.casa} x ${placarPorGols.fora}).`)
    }
    if (!mvpFinal) avisos.push("Nenhum MVP foi selecionado.")
    if (golsNormalizados.some(g => g.assistencia && g.assistencia === g.jogador)) {
      avisos.push("Existe gol com assistência do próprio autor.")
    }
    if (ocorrenciasPartida.some(o => /w\.?o/i.test(o)) && !sumulaObservacoes.trim()) {
      avisos.push("Súmula com W.O. precisa ter observação explicando a ocorrência.")
    }

    return avisos
  }

  const salvarHistoricoSumula = async (key, acao, anterior) => {
    if (!anterior) return
    const historicoRef = push(ref(db, `historicoSumulas/${key}`))
    await set(historicoRef, {
      acao,
      anterior,
      alteradoEm: new Date().toISOString(),
      alteradoPor: authUser?.email || "admin",
    })
  }

  const salvarPartida = async () => {
    if (!modalJogo) return
    const key = modalJogo.key
    const golsNormalizados = golsPartida.map(g => ({
      jogador: g.jogador,
      time: g.time || getTimeDoJogador(g.jogador, modalJogo.rodada) || "",
      assistencia: g.assistencia || "",
      assistenciaTime: g.assistencia ? (g.assistenciaTime || getTimeDoJogador(g.assistencia, modalJogo.rodada) || "") : "",
    }))
    const assistenciasPartida = golsNormalizados
      .filter(g => g.assistencia)
      .map(g => ({ jogador: g.assistencia, time: g.assistenciaTime }))
    const cartoesNormalizados = cartoesPartida.map(c => ({
      jogador: c.jogador,
      time: c.time || getTimeDoJogador(c.jogador, modalJogo.rodada) || "",
      tipo: c.tipo,
    }))
    const ocorrenciasNormalizadas = ocorrenciasPartida.map(o => String(o).trim()).filter(Boolean)
    const placarFinal = { casa: String(placar.casa || 0), fora: String(placar.fora || 0) }
    const mvpFinal = mvpSelecionado || getMvpAutomatico(key) || ""
    const avisos = validarSumula(placarFinal, golsNormalizados, mvpFinal)

    if (avisos.length > 0 && !window.confirm(`Conferir súmula:\n\n${avisos.join("\n")}\n\nDeseja salvar mesmo assim?`)) {
      return
    }

    const resultado = { casa: modalJogo.casa, fora: modalJogo.fora, placar: placarFinal }
    const sumula = {
      rodada: modalJogo.rodada,
      jogoIdx: modalJogo.jogoIdx,
      casa: modalJogo.casa,
      fora: modalJogo.fora,
      placar: placarFinal,
      gols: golsNormalizados,
      assistencias: assistenciasPartida,
      cartoes: cartoesNormalizados,
      ocorrencias: ocorrenciasNormalizadas,
      mvp: mvpFinal,
      observacoes: sumulaObservacoes.trim(),
      atualizadaEm: new Date().toISOString(),
      atualizadaPor: authUser?.email || "admin",
    }

    try {
      await salvarHistoricoSumula(key, sumulas[key] ? "edicao" : "criacao", sumulas[key])
      await update(ref(db), {
        [`resultados/${key}`]: resultado,
        [`gols/${key}`]: golsNormalizados,
        [`assistencias/${key}`]: assistenciasPartida,
        [`mvps/${key}`]: mvpFinal,
        [`sumulas/${key}`]: sumula,
      })
      mostrarAviso("Súmula salva e estatísticas atualizadas.", "sucesso")
      setModalJogo(null)
    } catch (error) {
      mostrarAviso("Não foi possível salvar. Verifique login/permissões do Firebase.", "erro")
    }
  }

  const excluirSumula = async () => {
    if (!modalJogo) return
    const key = modalJogo.key
    if (!window.confirm("Excluir esta súmula? A classificação e estatísticas desse jogo serão removidas.")) return

    try {
      await salvarHistoricoSumula(key, "exclusao", {
        resultado: resultados[key] || null,
        gols: gols[key] || [],
        assistencias: assistencias[key] || [],
        mvp: mvps[key] || "",
        sumula: sumulas[key] || null,
      })
      await update(ref(db), {
        [`resultados/${key}`]: null,
        [`gols/${key}`]: null,
        [`assistencias/${key}`]: null,
        [`mvps/${key}`]: null,
        [`sumulas/${key}`]: null,
      })
      mostrarAviso("Súmula excluída.", "sucesso")
      setModalJogo(null)
    } catch (error) {
      mostrarAviso("Não foi possível excluir. Verifique login/permissões do Firebase.", "erro")
    }
  }

  const entrarAdmin = async () => {
    setAuthError("")
    if (!adminEmail.trim() || !senhaInput) {
      setAuthError("Informe o e-mail e a senha de admin.")
      return
    }
    try {
      await signInWithEmailAndPassword(auth, adminEmail.trim(), senhaInput)
      setSenhaInput("")
    } catch {
      setAuthError("Não foi possível entrar com esse e-mail/senha.")
    }
  }

  const sairAdmin = async () => {
    if (adminModo === "firebase") await signOut(auth)
    setIsAdmin(false)
    setAdminModo(null)
    setAuthUser(null)
  }

  const baixarArquivo = (nome, conteudo, tipo) => {
    const blob = new Blob([conteudo], { type: tipo })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = nome
    a.click()
    URL.revokeObjectURL(url)
  }

  const exportarBackup = () => {
    const backup = {
      exportadoEm: new Date().toISOString(),
      times: TIMES,
      jogadores: JOGADORES,
      goleiros: GOLEIROS,
      resultados,
      gols,
      assistencias,
      mvps,
      sumulas,
      votacoes,
      fotos,
    }
    baixarArquivo("atletico-champions-backup.json", JSON.stringify(backup, null, 2), "application/json")
  }

  const exportarCSV = () => {
    const linhas = [["rodada", "jogo", "casa", "gols_casa", "gols_fora", "fora", "mvp", "observacoes"]]
    Object.entries(resultados).forEach(([key, r]) => {
      if (!r?.placar) return
      const s = sumulas[key] || {}
      linhas.push([
        key.split("-")[0],
        key,
        r.casa,
        r.placar.casa,
        r.placar.fora,
        r.fora,
        mvps[key] || "",
        s.observacoes || "",
      ])
    })
    const csv = linhas.map(linha => linha.map(valor => `"${String(valor).replace(/"/g, '""')}"`).join(",")).join("\n")
    baixarArquivo("atletico-champions-resultados.csv", csv, "text/csv;charset=utf-8")
  }

  const adicionarFoto = async () => {
    if (!isAdmin || !novaFotoUrl.trim()) return
    try {
      const novaRef = push(ref(db, `fotos/${rodadaFotoSelecionada}`))
      await set(novaRef, { url: novaFotoUrl.trim(), legenda: novaFotoLegenda.trim() })
      setNovaFotoUrl("")
      setNovaFotoLegenda("")
      mostrarAviso("Foto adicionada.", "sucesso")
    } catch (error) {
      mostrarAviso("Não foi possível adicionar a foto.", "erro")
    }
  }

  const removerFoto = async (rodada, fotoId) => {
    if (!isAdmin) return
    try {
      await set(ref(db, `fotos/${rodada}/${fotoId}`), null)
      mostrarAviso("Foto removida.", "sucesso")
    } catch (error) {
      mostrarAviso("Não foi possível remover a foto.", "erro")
    }
  }

  // ── confronto direto entre dois times (turno + returno) ──
  const calcConfrontoDireto = (nomeTimeA, nomeTimeB) => {
    let golsA = 0, golsB = 0, vitoriasA = 0, vitoriasB = 0, jogos = 0
    Object.values(resultados).forEach(r => {
      if (!r?.placar) return
      const ehAxB = r.casa === nomeTimeA && r.fora === nomeTimeB
      const ehBxA = r.casa === nomeTimeB && r.fora === nomeTimeA
      if (!ehAxB && !ehBxA) return
      jogos++
      const gc = parseInt(r.placar.casa) || 0
      const gf = parseInt(r.placar.fora) || 0
      if (ehAxB) { golsA += gc; golsB += gf; if (gc > gf) vitoriasA++; else if (gf > gc) vitoriasB++ }
      else { golsB += gc; golsA += gf; if (gc > gf) vitoriasB++; else if (gf > gc) vitoriasA++ }
    })
    return { jogos, golsA, golsB, vitoriasA, vitoriasB }
  }

  const classificacao = calcClassificacao()

  // ── próxima rodada sem resultados lançados ──
  const getProximaRodada = () => {
    for (const r of RODADAS) {
      const algumPendente = r.jogos.some((_, ji) => !resultados[`${r.rodada}-${ji}`]?.placar)
      if (algumPendente) return r
    }
    return null
  }
  const proximaRodada = getProximaRodada()

  // ── evolução da classificação rodada a rodada (posição de cada time após cada rodada) ──
  const calcEvolucao = () => {
    const posicoesPorRodada = {} // { timeId: [pos_r1, pos_r2, ...] }
    TIMES.forEach(t => { posicoesPorRodada[t.id] = [] })

    RODADAS.forEach(r => {
      const tabela = TIMES.map(t => ({ ...t, pts: 0, sg: 0, gp: 0 }))
      // acumula resultados até essa rodada (inclusive)
      RODADAS.filter(rr => rr.rodada <= r.rodada).forEach(rr => {
        rr.jogos.forEach((jogo, ji) => {
          const res = resultados[`${rr.rodada}-${ji}`]
          if (!res?.placar) return
          const casa = tabela.find(t => t.nome === res.casa)
          const fora = tabela.find(t => t.nome === res.fora)
          if (!casa || !fora) return
          const gc = parseInt(res.placar.casa) || 0
          const gf = parseInt(res.placar.fora) || 0
          casa.gp += gc; fora.gp += gf
          casa.sg += gc - gf; fora.sg += gf - gc
          if (gc > gf) casa.pts += 3
          else if (gc < gf) fora.pts += 3
          else { casa.pts++; fora.pts++ }
        })
      })
      const ordenado = [...tabela].sort((a, b) => b.pts - a.pts || b.sg - a.sg || b.gp - a.gp)
      ordenado.forEach((t, idx) => posicoesPorRodada[t.id].push(idx + 1))
    })
    return posicoesPorRodada
  }
  const artilheiros = calcArtilheiros()
  const assLista = calcAssistencias()
  const mvpLista = calcMvps()
  const notasGerais = calcNotasGerais()

  // ── última rodada jogada (para destaque "Jogador da Semana") ──
  const getUltimaRodadaInfo = () => {
    const keysComResultado = Object.keys(resultados).filter(k => resultados[k]?.placar)
    if (keysComResultado.length === 0) return null
    const ultimaRodadaNum = Math.max(...keysComResultado.map(k => parseInt(k.split('-')[0])))
    const keysDaRodada = keysComResultado.filter(k => parseInt(k.split('-')[0]) === ultimaRodadaNum)
    let mvpDaRodada = null
    keysDaRodada.forEach(k => {
      if (mvps[k]) mvpDaRodada = mvps[k]
    })
    let golsDaRodada = []
    keysDaRodada.forEach(k => {
      if (Array.isArray(gols[k])) golsDaRodada = [...golsDaRodada, ...gols[k]]
    })
    const artilheiroRodada = golsDaRodada.length > 0
      ? Object.entries(golsDaRodada.reduce((acc, g) => { acc[g.jogador] = (acc[g.jogador] || 0) + 1; return acc }, {}))
          .sort((a, b) => b[1] - a[1])[0]
      : null
    return { rodada: ultimaRodadaNum, mvp: mvpDaRodada, artilheiro: artilheiroRodada }
  }
  const ultimaRodadaInfo = getUltimaRodadaInfo()

  // ── compartilhar resultado de um jogo ──
  const compartilharResultado = (key, jogo) => {
    const res = resultados[key]
    if (!res) return
    const golsJogo = Array.isArray(gols[key]) ? gols[key] : []
    const sumulaJogo = sumulas[key]
    const mvpJogo = mvps[key]
    const cartoesJogo = Array.isArray(sumulaJogo?.cartoes) ? sumulaJogo.cartoes : []
    const ocorrenciasJogo = Array.isArray(sumulaJogo?.ocorrencias) ? sumulaJogo.ocorrencias : []
    let texto = `📋 SÚMULA OFICIAL - CHAMPIONS LEAGUE ATLÉTICO PARAÍSO\n\n`
    texto += `${jogo[0]} ${res.placar.casa} x ${res.placar.fora} ${jogo[1]}\n\n`
    if (golsJogo.length > 0) {
      texto += `⚽ Gols:\n`
      golsJogo.forEach(g => {
        texto += g.assistencia ? `${g.jogador} (assist: ${g.assistencia})\n` : `${g.jogador}\n`
      })
      texto += `\n`
    }
    if (cartoesJogo.length > 0) {
      texto += `🟨 Cartões:\n`
      cartoesJogo.forEach(c => { texto += `${c.tipo === "vermelho" ? "🟥" : "🟨"} ${c.jogador}\n` })
      texto += `\n`
    }
    if (ocorrenciasJogo.length > 0) {
      texto += `📌 Ocorrências:\n`
      ocorrenciasJogo.forEach(o => { texto += `${o}\n` })
      texto += `\n`
    }
    if (mvpJogo) texto += `🌟 MVP: ${mvpJogo}\n`
    if (sumulaJogo?.observacoes) texto += `📝 Observações: ${sumulaJogo.observacoes}\n`
    if (navigator.share) {
      navigator.share({ text: texto }).catch(() => {})
    } else {
      navigator.clipboard.writeText(texto)
      alert("Súmula copiada! Cole no WhatsApp do grupo 📋")
    }
  }

  const normalizarCPF = (valor) => valor.replace(/\D/g, "")
  const formatarCPF = (valor) => {
    const cpf = normalizarCPF(valor).slice(0, 11)
    return cpf
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{1,2})$/, "$1-$2")
  }

  // A chave só serve para impedir voto duplicado. Ela fica em controleVotos,
  // que ninguém consegue ler (nem o próprio app), e nunca junto das notas.
  const gerarChaveCPF = async (cpf) => {
    if (!window.crypto?.subtle) throw new Error("crypto indisponível")
    const bytes = new TextEncoder().encode(cpf)
    const hash = await window.crypto.subtle.digest("SHA-256", bytes)
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("")
  }

  const abrirModalVotacao = (key, rodada, jogoIdx, casa, fora) => {
    const jogadores = getJogadoresDaPartida(casa, fora, rodada)
    setModalVotacao({ key, rodada, jogoIdx, casa, fora, jogadores })
    setCpfVotacao("")
    setNotasVotacao(Object.fromEntries(jogadores.map(j => [j.nome, ""])))
    setVotoErro("")
  }

  const salvarVoto = async () => {
    if (!modalVotacao) return
    if (!votacoes[modalVotacao.key]?.aberta) {
      setVotoErro("A votação deste jogo está fechada.")
      return
    }
    const cpf = normalizarCPF(cpfVotacao)
    if (cpf.length !== 11) {
      setVotoErro("Informe um CPF com 11 dígitos.")
      return
    }
    const notas = []
    modalVotacao.jogadores.forEach(j => {
      const valor = Number(notasVotacao[j.nome])
      if (Number.isFinite(valor) && valor >= 0 && valor <= 10) notas.push({ jogador: j.nome, nota: valor })
    })
    if (notas.length === 0) {
      setVotoErro("Dê pelo menos uma nota de 0 a 10.")
      return
    }
    let chaveCPF
    try {
      chaveCPF = await gerarChaveCPF(cpf)
    } catch {
      setVotoErro("Seu navegador não permite votar com segurança. Tente outro navegador.")
      return
    }
    const key = modalVotacao.key
    const votoId = push(ref(db, `votacoes/${key}/notas`)).key
    try {
      // As duas gravações acontecem juntas: se o CPF já votou, as regras recusam tudo.
      await update(ref(db), {
        [`controleVotos/${key}/${chaveCPF}`]: true,
        [`votacoes/${key}/notas/${votoId}`]: { notas, criadoEm: new Date().toISOString() },
      })
      mostrarAviso("Voto registrado. Obrigado!", "sucesso")
      setModalVotacao(null)
    } catch (error) {
      if (String(error?.code || error?.message || "").toLowerCase().includes("permission")) {
        setVotoErro("Este CPF já votou nesse jogo, ou a votação foi fechada.")
      } else {
        setVotoErro("Não foi possível registrar o voto. Tente novamente.")
      }
    }
  }

  // Move os votos do formato antigo (chave derivada do CPF, visível para todos)
  // para o formato novo: notas públicas sem CPF + controle de voto único fechado.
  const migrarVotosAntigos = async () => {
    if (!isAdmin) return
    const mudancas = {}
    let total = 0
    Object.entries(votacoes).forEach(([key, votacao]) => {
      Object.entries(votacao?.votos || {}).forEach(([chaveCPF, voto]) => {
        const votoId = push(ref(db, `votacoes/${key}/notas`)).key
        mudancas[`votacoes/${key}/notas/${votoId}`] = { notas: voto?.notas || [], criadoEm: voto?.criadoEm || new Date().toISOString() }
        mudancas[`controleVotos/${key}/${chaveCPF}`] = true
        total += 1
      })
      if (votacao?.votos) mudancas[`votacoes/${key}/votos`] = null
    })
    if (total === 0) return
    try {
      await update(ref(db), mudancas)
      mostrarAviso(`${total} voto(s) antigo(s) protegidos.`, "sucesso")
    } catch (error) {
      mostrarAviso("Não foi possível proteger os votos antigos. Confira se as regras novas já foram publicadas.", "erro")
    }
  }

  const definirVotacao = async (key, aberta, jogo, rodada, jogoIdx) => {
    if (!isAdmin) return
    try {
      await update(ref(db), {
        [`votacoes/${key}/aberta`]: aberta,
        [`votacoes/${key}/rodada`]: rodada,
        [`votacoes/${key}/jogoIdx`]: jogoIdx,
        [`votacoes/${key}/casa`]: jogo[0],
        [`votacoes/${key}/fora`]: jogo[1],
      })
      mostrarAviso(aberta ? "Votação aberta para este jogo." : "Votação fechada.", "sucesso")
    } catch (error) {
      mostrarAviso("Não foi possível alterar a votação.", "erro")
    }
  }

  const compartilharVotacao = (key, jogo) => {
    const url = new URL(window.location.href)
    url.searchParams.set("voto", key)
    const texto = `Votação aberta - ${jogo[0]} x ${jogo[1]}\nDê sua nota de 0 a 10 e ajude a escolher o MVP:\n${url.toString()}`
    if (navigator.share) {
      navigator.share({ text: texto }).catch(() => {})
    } else {
      navigator.clipboard.writeText(texto)
      alert("Link da votação copiado para enviar no WhatsApp.")
    }
  }

  const jogadoresCasa = modalJogo ? getJogadoresDoTimeNaRodada(modalJogo.casa, modalJogo.rodada) : []
  const jogadoresFora = modalJogo ? getJogadoresDoTimeNaRodada(modalJogo.fora, modalJogo.rodada) : []
  const todosJogadores = modalJogo ? getJogadoresDaPartida(modalJogo.casa, modalJogo.fora, modalJogo.rodada) : []
  const mvpAutomaticoModal = modalJogo ? getMvpAutomatico(modalJogo.key) : ""

  useEffect(() => {
    if (loading || modalVotacao) return
    const params = new URLSearchParams(window.location.search)
    const key = params.get("voto")
    if (!key || votoLinkAberto === key) return
    const votacao = votacoes[key]
    if (!votacao?.aberta || !votacao.casa || !votacao.fora || !votacao.rodada) return
    abrirModalVotacao(key, Number(votacao.rodada), Number(votacao.jogoIdx || 0), votacao.casa, votacao.fora)
    setVotoLinkAberto(key)
  }, [loading, votacoes, modalVotacao, votoLinkAberto])

  const S = {
    page: { minHeight: "100vh", background: "#0a0e1a", color: "#fff", fontFamily: "'Segoe UI', sans-serif" },
    header: { background: "linear-gradient(135deg, #1a1f3a 0%, #0d1228 100%)", borderBottom: "1px solid #1e2d5a", padding: "20px 16px 0" },
    inner: { maxWidth: 700, margin: "0 auto" },
    card: { background: "#111827", border: "1px solid #1e2d5a", borderRadius: 10, padding: "12px 16px", marginBottom: 8 },
    row: { display: "flex", alignItems: "center", gap: 12, padding: "14px 0", borderBottom: "1px solid #1e2d5a" },
    empty: { textAlign: "center", color: "#6b7db3", padding: 40 },
    select: { width: "100%", padding: "8px 10px", background: "#1a1f3a", border: "1px solid #1e2d5a", borderRadius: 6, color: "#fff", marginBottom: 8, fontSize: 13 },
    btn: { width: "100%", padding: "9px", background: "#FFD700", border: "none", borderRadius: 6, fontWeight: 700, fontSize: 13, cursor: "pointer", color: "#0a0e1a" },
    btnSalvar: { width: "100%", padding: "12px", background: "linear-gradient(135deg, #FFD700, #FFA500)", border: "none", borderRadius: 8, fontWeight: 800, fontSize: 15, cursor: "pointer", color: "#0a0e1a" },
  }

  if (loading) return (
    <div style={{ ...S.page, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 16 }}>
      <div style={{ fontSize: 48 }}>🏆</div>
      <div style={{ color: "#FFD700", fontWeight: 700 }}>Carregando campeonato...</div>
    </div>
  )

  return (
    <div style={S.page}>
      {/* HEADER */}
      <div style={S.header}>
        <div style={S.inner}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
            <div style={{ fontSize: 36 }}>🏆</div>
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: 1, color: "#FFD700" }}>CHAMPIONS LEAGUE</div>
              <div style={{ fontSize: 12, color: "#6b7db3", letterSpacing: 2 }}>ATLÉTICO PARAÍSO • 2026</div>
            </div>
            {!isAdmin ? (
              <div style={{ display: "grid", gap: 5, width: "min(100%, 240px)", marginLeft: "auto" }}>
                <input placeholder="E-mail admin" type="email" value={adminEmail}
                  onChange={e => setAdminEmail(e.target.value)}
                  style={{ padding: "6px 8px", background: "#1a1f3a", border: "1px solid #1e2d5a", borderRadius: 6, color: "#fff", fontSize: 12 }} />
                <div style={{ display: "flex", gap: 6 }}>
                  <input placeholder="Senha" type="password" value={senhaInput}
                    onChange={e => setSenhaInput(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && entrarAdmin()}
                    style={{ minWidth: 0, flex: 1, padding: "6px 8px", background: "#1a1f3a", border: "1px solid #1e2d5a", borderRadius: 6, color: "#fff", fontSize: 12 }} />
                  <button onClick={entrarAdmin} style={{ padding: "6px 10px", background: "#FFD700", border: "none", borderRadius: 6, fontWeight: 700, fontSize: 11, cursor: "pointer", color: "#0a0e1a" }}>
                    Entrar
                  </button>
                </div>
                {authError && <div style={{ color: "#f44336", fontSize: 10 }}>{authError}</div>}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                <span style={{ fontSize: 11, color: "#4caf50", fontWeight: 700 }}>
                  ✓ ADMIN {authUser?.email ? `• ${authUser.email}` : ""}
                </span>
                {contarVotosAntigos() > 0 && (
                  <button onClick={migrarVotosAntigos} style={{ padding: "4px 8px", background: "none", border: "1px solid #22c55e", borderRadius: 6, color: "#22c55e", fontSize: 11, cursor: "pointer" }}>
                    Proteger votos antigos ({contarVotosAntigos()})
                  </button>
                )}
                <button onClick={exportarBackup} style={{ padding: "4px 8px", background: "none", border: "1px solid #1e2d5a", borderRadius: 6, color: "#FFD700", fontSize: 11, cursor: "pointer" }}>JSON</button>
                <button onClick={exportarCSV} style={{ padding: "4px 8px", background: "none", border: "1px solid #1e2d5a", borderRadius: 6, color: "#6CABDD", fontSize: 11, cursor: "pointer" }}>CSV</button>
                <button onClick={sairAdmin} style={{ padding: "4px 8px", background: "none", border: "1px solid #f44336", borderRadius: 6, color: "#f44336", fontSize: 11, cursor: "pointer" }}>Sair</button>
              </div>
            )}
          </div>

          {aviso && (
            <div style={{
              background: aviso.tipo === "erro" ? "#f4433622" : "#22c55e22",
              border: `1px solid ${aviso.tipo === "erro" ? "#f4433655" : "#22c55e55"}`,
              color: aviso.tipo === "erro" ? "#fca5a5" : "#86efac",
              borderRadius: 8,
              padding: "8px 12px",
              fontSize: 12,
              fontWeight: 700,
              marginBottom: 12,
            }}>
              {aviso.texto}
            </div>
          )}

          {proximaRodada && (
            <div onClick={() => setTab(4)} style={{
              cursor: "pointer", background: "linear-gradient(135deg, #FFD70022, #FFA50011)",
              border: "1px solid #FFD70044", borderRadius: 10, padding: "10px 14px", marginBottom: 14
            }}>
              <div style={{ fontSize: 10, color: "#FFD700", letterSpacing: 1.5, fontWeight: 700, marginBottom: 6 }}>
                ⏭️ PRÓXIMO • RODADA {proximaRodada.rodada} • {proximaRodada.data}/2026
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {proximaRodada.jogos.map((jogo, ji) => {
                  const key = `${proximaRodada.rodada}-${ji}`
                  const jaTemResultado = resultados[key]?.placar
                  if (jaTemResultado) return null
                  return (
                    <div key={ji} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 12 }}>
                      <span style={{ fontWeight: 600 }}>{jogo[0]}</span>
                      <span style={{ color: "#6b7db3" }}>x</span>
                      <span style={{ fontWeight: 600 }}>{jogo[1]}</span>
                      <span style={{ fontSize: 10, color: "#FFD700" }}>⏰ {jogo[2]}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div style={{ display: "flex", gap: 4, overflowX: "auto" }}>
            {TABS.map((t, i) => (
              <button key={i} onClick={() => setTab(i)} style={{
                padding: "10px 14px", border: "none", cursor: "pointer", whiteSpace: "nowrap",
                fontSize: 12, fontWeight: 600, borderRadius: "8px 8px 0 0",
                background: tab === i ? "#FFD700" : "transparent",
                color: tab === i ? "#0a0e1a" : "#6b7db3",
              }}>{t}</button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ ...S.inner, padding: 16 }}>

        {/* CLASSIFICAÇÃO */}
        {tab === 0 && (
          <div>
            {ultimaRodadaInfo && (ultimaRodadaInfo.mvp || ultimaRodadaInfo.artilheiro) && (
              <div style={{
                background: "linear-gradient(135deg, #c084fc22, #FFD70022)", border: "1px solid #c084fc55",
                borderRadius: 12, padding: 14, marginBottom: 16
              }}>
                <div style={{ fontSize: 10, color: "#c084fc", letterSpacing: 2, marginBottom: 8, fontWeight: 700 }}>
                  ⭐ DESTAQUES DA RODADA {ultimaRodadaInfo.rodada}
                </div>
                <div style={{ display: "flex", gap: 16 }}>
                  {ultimaRodadaInfo.mvp && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 18 }}>🌟</span>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{ultimaRodadaInfo.mvp}</div>
                        <div style={{ fontSize: 10, color: "#6b7db3" }}>MVP da rodada</div>
                      </div>
                    </div>
                  )}
                  {ultimaRodadaInfo.artilheiro && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 18 }}>⚽</span>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{ultimaRodadaInfo.artilheiro[0]}</div>
                        <div style={{ fontSize: 10, color: "#6b7db3" }}>{ultimaRodadaInfo.artilheiro[1]} gol(s) na rodada</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "#6b7db3", fontSize: 11, letterSpacing: 1 }}>
                  <th style={{ textAlign: "left", padding: "8px 4px" }}>#</th>
                  <th style={{ textAlign: "left", padding: "8px 4px" }}>TIME</th>
                  <th style={{ padding: "8px 4px" }}>J</th>
                  <th style={{ padding: "8px 4px" }}>V</th>
                  <th style={{ padding: "8px 4px" }}>E</th>
                  <th style={{ padding: "8px 4px" }}>D</th>
                  <th style={{ padding: "8px 4px" }}>SG</th>
                  <th style={{ padding: "8px 4px", color: "#FFD700" }}>PTS</th>
                </tr>
              </thead>
              <tbody>
                {classificacao.map((t, i) => (
                  <tr key={t.id} style={{ borderBottom: "1px solid #1e2d5a", background: i < 4 ? "rgba(255,215,0,0.04)" : "transparent" }}>
                    <td style={{ padding: "12px 4px", color: i < 4 ? "#FFD700" : "#6b7db3", fontWeight: 700 }}>{i < 4 ? "●" : i + 1}</td>
                    <td style={{ padding: "12px 4px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ width: 8, height: 8, borderRadius: "50%", background: t.cor }} />
                        <span style={{ fontWeight: 600 }}>{t.nome}</span>
                      </div>
                      <div style={{ fontSize: 10, color: "#6b7db3" }}>{t.capitao}</div>
                    </td>
                    <td style={{ textAlign: "center", padding: "12px 4px", color: "#8899cc" }}>{t.j}</td>
                    <td style={{ textAlign: "center", padding: "12px 4px", color: "#4caf50" }}>{t.v}</td>
                    <td style={{ textAlign: "center", padding: "12px 4px", color: "#ff9800" }}>{t.e}</td>
                    <td style={{ textAlign: "center", padding: "12px 4px", color: "#f44336" }}>{t.d}</td>
                    <td style={{ textAlign: "center", padding: "12px 4px" }}>{t.sg > 0 ? `+${t.sg}` : t.sg}</td>
                    <td style={{ textAlign: "center", padding: "12px 4px", fontWeight: 800, color: "#FFD700", fontSize: 15 }}>{t.pts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginTop: 12, fontSize: 11, color: "#6b7db3", display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ color: "#FFD700" }}>●</span> Top 4 avança para o mata-mata
            </div>

            {/* Evolução na tabela */}
            {(() => {
              const evolucao = calcEvolucao()
              const temDados = Object.values(evolucao).some(arr => arr.length > 0)
              if (!temDados) return null
              const maxPos = 6
              const largura = 280
              const altura = 110
              const passoX = largura / Math.max(RODADAS.length - 1, 1)
              const passoY = altura / (maxPos - 1)
              return (
                <div style={{ marginTop: 24 }}>
                  <div style={{ fontSize: 10, color: "#6b7db3", letterSpacing: 2, marginBottom: 10 }}>📈 EVOLUÇÃO NA TABELA</div>
                  <div style={{ ...S.card, overflowX: "auto" }}>
                    <svg width={largura + 30} height={altura + 24} style={{ display: "block" }}>
                      {/* linhas guia */}
                      {[1, 2, 3, 4, 5, 6].map(pos => (
                        <line key={pos} x1={20} y1={(pos - 1) * passoY + 8} x2={largura + 20} y2={(pos - 1) * passoY + 8}
                          stroke="#1e2d5a" strokeWidth="1" />
                      ))}
                      {/* labels de posição */}
                      {[1, 4, 6].map(pos => (
                        <text key={pos} x={0} y={(pos - 1) * passoY + 12} fill="#6b7db3" fontSize="9">{pos}º</text>
                      ))}
                      {/* linhas dos times */}
                      {TIMES.map(t => {
                        const posicoes = evolucao[t.id]
                        if (!posicoes || posicoes.length === 0) return null
                        const pontos = posicoes.map((pos, i) => `${i * passoX + 20},${(pos - 1) * passoY + 8}`).join(" ")
                        const corLinha = t.cor === "#FFFFFF" ? "#cccccc" : t.cor === "#000000" ? "#888888" : t.cor
                        return (
                          <g key={t.id}>
                            <polyline points={pontos} fill="none" stroke={corLinha} strokeWidth="2" opacity="0.85" />
                            {posicoes.map((pos, i) => (
                              <circle key={i} cx={i * passoX + 20} cy={(pos - 1) * passoY + 8} r="2.5" fill={corLinha} />
                            ))}
                          </g>
                        )
                      })}
                    </svg>
                    {/* legenda */}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 8 }}>
                      {TIMES.map(t => {
                        const posicoes = evolucao[t.id]
                        if (!posicoes || posicoes.length === 0) return null
                        const corLinha = t.cor === "#FFFFFF" ? "#cccccc" : t.cor === "#000000" ? "#888888" : t.cor
                        const ultima = posicoes[posicoes.length - 1]
                        const primeira = posicoes[0]
                        const tendencia = ultima < primeira ? "↑" : ultima > primeira ? "↓" : "→"
                        const corTendencia = ultima < primeira ? "#4caf50" : ultima > primeira ? "#f44336" : "#6b7db3"
                        return (
                          <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10 }}>
                            <div style={{ width: 8, height: 8, borderRadius: "50%", background: corLinha }} />
                            <span>{t.nome}</span>
                            <span style={{ color: corTendencia, fontWeight: 800 }}>{tendencia}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )
            })()}
          </div>
        )}

        {/* ARTILHEIROS */}
        {tab === 1 && (
          <div>
            {artilheiros.length === 0 ? (
              <div style={S.empty}><div style={{ fontSize: 48, marginBottom: 12 }}>⚽</div><div>Nenhum gol registrado ainda</div></div>
            ) : artilheiros.map((a, i) => {
              const t = TIMES.find(t => t.id === a.time)
              return (
                <div key={a.nome} style={S.row}>
                  <div style={{ fontSize: 20, fontWeight: 800, color: i === 0 ? "#FFD700" : "#6b7db3", width: 30, textAlign: "center" }}>
                    {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : i + 1}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{a.nome}</div>
                    <div style={{ fontSize: 11, color: t?.cor }}>{t?.nome}</div>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: "#FFD700" }}>{a.gols}</div>
                  <div style={{ fontSize: 11, color: "#6b7db3" }}>gols</div>
                </div>
              )
            })}
          </div>
        )}

        {/* ASSISTÊNCIAS */}
        {tab === 2 && (
          <div>
            {assLista.length === 0 ? (
              <div style={S.empty}><div style={{ fontSize: 48, marginBottom: 12 }}>🎯</div><div>Nenhuma assistência ainda</div></div>
            ) : assLista.map((a, i) => {
              const t = TIMES.find(t => t.id === a.time)
              return (
                <div key={a.nome} style={S.row}>
                  <div style={{ fontSize: 20, width: 30, textAlign: "center" }}>
                    {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : i + 1}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{a.nome}</div>
                    <div style={{ fontSize: 11, color: t?.cor }}>{t?.nome}</div>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: "#6CABDD" }}>{a.assists}</div>
                  <div style={{ fontSize: 11, color: "#6b7db3" }}>assists</div>
                </div>
              )
            })}
          </div>
        )}

        {/* MVP */}
        {tab === 3 && (
          <div>
            {mvpLista.length === 0 ? (
              <div style={S.empty}><div style={{ fontSize: 48, marginBottom: 12 }}>🌟</div><div>Nenhum MVP ainda</div></div>
            ) : mvpLista.map((m, i) => {
              const t = TIMES.find(t => t.id === m.time)
              return (
                <div key={m.nome} style={S.row}>
                  <div style={{ fontSize: 20, width: 30, textAlign: "center" }}>
                    {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : i + 1}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{m.nome}</div>
                    <div style={{ fontSize: 11, color: t?.cor }}>{t?.nome}</div>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: "#c084fc" }}>{m.count}x</div>
                  <div style={{ fontSize: 11, color: "#6b7db3" }}>MVP</div>
                </div>
              )
            })}
          </div>
        )}

        {/* JOGOS */}
        {tab === 4 && (
          <div>
            {!isAdmin && (
              <div style={{ background: "#1a1f3a", border: "1px solid #1e2d5a", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 12, color: "#6b7db3", textAlign: "center" }}>
                👁️ Modo visualização — Entre como admin para lançar resultados
              </div>
            )}
            {RODADAS.map(r => (
              <div key={r.rodada} style={{ marginBottom: 24 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <div style={{ fontWeight: 700, color: "#FFD700", fontSize: 13, letterSpacing: 1 }}>RODADA {r.rodada}</div>
                  <div style={{ fontSize: 11, color: "#6b7db3" }}>📅 {r.data}/2026</div>
                </div>
                {r.jogos.map((jogo, ji) => {
                  const key = `${r.rodada}-${ji}`
                  const res = resultados[key]
                  const votacao = votacoes[key] || {}
                  const tCasa = getTimeByNome(jogo[0])
                  const tFora = getTimeByNome(jogo[1])
                  const horario = jogo[2]
                  return (
                    <div key={ji} style={{ ...S.card, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <div onClick={() => abrirModal(r.rodada, ji, jogo[0], jogo[1])}
                        style={{ flex: 1, minWidth: 260, display: "flex", alignItems: "center", gap: 8, cursor: isAdmin ? "pointer" : "default" }}
                      >
                        <div style={{ flex: 1, textAlign: "right" }}>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{jogo[0]}</div>
                          <div style={{ fontSize: 10, color: tCasa?.cor }}>{tCasa?.capitao}</div>
                        </div>
                        <div style={{ textAlign: "center" }}>
                          <div style={{ padding: "4px 10px", background: res ? "#1e2d5a" : "#1a1f3a", borderRadius: 6, minWidth: 56, fontWeight: 800, fontSize: 15, color: res ? "#FFD700" : "#6b7db3" }}>
                            {res ? `${res.placar.casa} x ${res.placar.fora}` : "vs"}
                          </div>
                          <div style={{ fontSize: 9, color: "#6b7db3", marginTop: 3 }}>⏰ {horario}</div>
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{jogo[1]}</div>
                          <div style={{ fontSize: 10, color: tFora?.cor }}>{tFora?.capitao}</div>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                        {votacao.aberta && (
                          <button onClick={(e) => { e.stopPropagation(); abrirModalVotacao(key, r.rodada, ji, jogo[0], jogo[1]) }}
                            style={{ background: "#22c55e22", border: "1px solid #22c55e66", borderRadius: 6, padding: "6px 8px", cursor: "pointer", color: "#22c55e", fontSize: 12, fontWeight: 800 }}
                          >Votar</button>
                        )}
                        {res && (
                          <button onClick={(e) => { e.stopPropagation(); compartilharVotacao(key, jogo) }}
                            style={{ background: "none", border: "1px solid #1e2d5a", borderRadius: 6, padding: "6px 8px", cursor: "pointer", color: "#6b7db3", fontSize: 12, fontWeight: 700 }}
                          >Link</button>
                        )}
                        {isAdmin && res && (
                          <button onClick={(e) => { e.stopPropagation(); definirVotacao(key, !votacao.aberta, jogo, r.rodada, ji) }}
                            style={{ background: votacao.aberta ? "#f4433622" : "#1a1f3a", border: "1px solid #1e2d5a", borderRadius: 6, padding: "6px 8px", cursor: "pointer", color: votacao.aberta ? "#f44336" : "#FFD700", fontSize: 11, fontWeight: 800 }}
                          >{votacao.aberta ? "Fechar" : "Abrir"}</button>
                        )}
                      </div>
                      {res && (
                        <button onClick={(e) => { e.stopPropagation(); compartilharResultado(key, jogo) }}
                          style={{ background: "none", border: "1px solid #1e2d5a", borderRadius: 6, padding: "6px 8px", cursor: "pointer", color: "#6b7db3", fontSize: 14 }}
                        >📤</button>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}

        {/* ELENCOS */}
        {tab === 5 && (
          <div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 20 }}>
              {TIMES.map(t => (
                <button key={t.id} onClick={() => setTimeSelecionado(t.id)} style={{
                  padding: "7px 13px", border: `2px solid ${timeSelecionado === t.id ? t.cor : "#1e2d5a"}`,
                  borderRadius: 20, background: timeSelecionado === t.id ? t.cor + "22" : "transparent",
                  color: timeSelecionado === t.id ? t.cor : "#6b7db3",
                  fontWeight: 700, fontSize: 12, cursor: "pointer",
                }}>{t.nome}</button>
              ))}
            </div>
            {TIMES.filter(t => t.id === timeSelecionado).map(time => {
              const jogadoresTime = JOGADORES.filter(j => j.time === timeSelecionado)
              const goleiro = GOLEIROS[timeSelecionado]
              const goleiroJogador = JOGADORES.find(j => j.nome === goleiro)
              const incompleto = TIMES_INCOMPLETOS[timeSelecionado] || jogadoresTime.length < 7
              const artMap = calcArtilheiros()
              const assMap = calcAssistencias()
              const mvpMap = calcMvps()
              return (
                <div key={time.id}>
                  <div style={{ background: `linear-gradient(135deg, ${time.cor}33, ${time.corSecundaria}22)`, border: `1px solid ${time.cor}55`, borderRadius: 12, padding: 16, marginBottom: 16 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <div style={{ width: 12, height: 40, borderRadius: 3, background: time.cor }} />
                      <div>
                        <div style={{ fontSize: 20, fontWeight: 800, color: time.cor === "#FFFFFF" || time.cor === "#000000" ? "#fff" : time.cor }}>{time.nome}</div>
                        <div style={{ fontSize: 12, color: "#8899cc" }}>Capitão: {time.capitao} • Goleiro: {goleiro}</div>
                      </div>
                      <div style={{ marginLeft: "auto", fontSize: 28, fontWeight: 800, color: "#8899cc" }}>{jogadoresTime.length + 1}</div>
                    </div>
                    {incompleto && (
                      <div style={{ marginTop: 10, fontSize: 11, color: "#FFD700", background: "#1a1f3a", borderRadius: 6, padding: "6px 10px", display: "inline-block" }}>
                        ⏳ Time incompleto — aguardando reforços
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: "#6b7db3", letterSpacing: 2, marginBottom: 6 }}>GOLEIRO</div>
                  <div onClick={() => goleiroJogador && setJogadorSelecionado(goleiroJogador)}
                    style={{ ...S.card, display: "flex", alignItems: "center", gap: 12, marginBottom: 16, cursor: goleiroJogador ? "pointer" : "default" }}>
                    <div style={{ fontSize: 20 }}>🧤</div>
                    <div>
                      <div style={{ fontWeight: 700 }}>{goleiro}</div>
                      <div style={{ fontSize: 11, color: "#6b7db3" }}>Goleiro</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 10, color: "#6b7db3", letterSpacing: 2, marginBottom: 6 }}>LINHA</div>
                  {jogadoresTime.map(j => {
                    const gols = artMap.find(a => a.nome === j.nome)?.gols || 0
                    const assists = assMap.find(a => a.nome === j.nome)?.assists || 0
                    const mvps = mvpMap.find(m => m.nome === j.nome)?.count || 0
                    const funcaoCor = j.funcao === "Capitão" ? "#FFD700" : "#6b7db3"
                    return (
                      <div key={j.nome} onClick={() => setJogadorSelecionado(j)}
                        style={{ ...S.card, display: "flex", alignItems: "center", gap: 12, cursor: "pointer", transition: "border-color 0.2s" }}
                        onMouseEnter={e => e.currentTarget.style.borderColor = "#FFD700"}
                        onMouseLeave={e => e.currentTarget.style.borderColor = "#1e2d5a"}
                      >
                        <div style={{ flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ fontWeight: 700 }}>{j.nome}</span>
                            {j.funcao !== "Jogador" && (
                              <span style={{ fontSize: 10, color: funcaoCor, border: `1px solid ${funcaoCor}55`, borderRadius: 4, padding: "1px 5px" }}>{j.funcao}</span>
                            )}
                            {j.status && (
                              <span style={{ fontSize: 10, color: "#f44336", border: "1px solid #f4433655", borderRadius: 4, padding: "1px 5px" }}>{j.status}</span>
                            )}
                            {j.aPartirRodada && (
                              <span style={{ fontSize: 10, color: "#6CABDD", border: "1px solid #6CABDD55", borderRadius: 4, padding: "1px 5px" }}>R{j.aPartirRodada}</span>
                            )}
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 12, fontSize: 12 }}>
                          <div style={{ textAlign: "center" }}>
                            <div style={{ fontWeight: 800, color: "#FFD700" }}>{gols}</div>
                            <div style={{ fontSize: 10, color: "#6b7db3" }}>⚽</div>
                          </div>
                          <div style={{ textAlign: "center" }}>
                            <div style={{ fontWeight: 800, color: "#6CABDD" }}>{assists}</div>
                            <div style={{ fontSize: 10, color: "#6b7db3" }}>🎯</div>
                          </div>
                          <div style={{ textAlign: "center" }}>
                            <div style={{ fontWeight: 800, color: "#c084fc" }}>{mvps}</div>
                            <div style={{ fontSize: 10, color: "#6b7db3" }}>🌟</div>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                  {incompleto && (
                    <div style={{ ...S.card, display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed #6b7db3", color: "#6b7db3", fontSize: 13 }}>
                      + Vaga(s) em aberto
                    </div>
                  )}

                  {/* Histórico de confrontos do time */}
                  {(() => {
                    const jogosDoTime = Object.entries(resultados)
                      .filter(([k, r]) => r?.placar && (r.casa === time.nome || r.fora === time.nome))
                      .sort((a, b) => {
                        const ra = parseInt(a[0].split('-')[0])
                        const rb = parseInt(b[0].split('-')[0])
                        return rb - ra
                      })
                    if (jogosDoTime.length === 0) return null
                    return (
                      <div style={{ marginTop: 16 }}>
                        <div style={{ fontSize: 10, color: "#6b7db3", letterSpacing: 2, marginBottom: 6 }}>HISTÓRICO DE CONFRONTOS</div>
                        {jogosDoTime.map(([key, r]) => {
                          const ehCasa = r.casa === time.nome
                          const adversario = ehCasa ? r.fora : r.casa
                          const golsTime = parseInt(ehCasa ? r.placar.casa : r.placar.fora) || 0
                          const golsAdv = parseInt(ehCasa ? r.placar.fora : r.placar.casa) || 0
                          const tAdv = getTimeByNome(adversario)
                          const resultado = golsTime > golsAdv ? "V" : golsTime < golsAdv ? "D" : "E"
                          const corResultado = resultado === "V" ? "#4caf50" : resultado === "D" ? "#f44336" : "#ff9800"
                          return (
                            <div key={key} style={{ ...S.card, display: "flex", alignItems: "center", gap: 10 }}>
                              <div style={{
                                width: 22, height: 22, borderRadius: 5, background: corResultado + "33",
                                color: corResultado, fontWeight: 800, fontSize: 11,
                                display: "flex", alignItems: "center", justifyContent: "center"
                              }}>{resultado}</div>
                              <div style={{ fontSize: 11, color: "#6b7db3" }}>{ehCasa ? "vs" : "@"}</div>
                              <div style={{ flex: 1, fontWeight: 600, fontSize: 13, color: tAdv?.cor }}>{adversario}</div>
                              <div style={{ fontWeight: 800, fontSize: 14 }}>{golsTime} x {golsAdv}</div>
                            </div>
                          )
                        })}
                      </div>
                    )
                  })()}
                </div>
              )
            })}
          </div>
        )}

        {/* MATA-MATA */}
        {tab === 6 && (
          <div>
            <div style={{ background: "#1a1f3a", border: "1px solid #1e2d5a", borderRadius: 8, padding: "10px 14px", marginBottom: 20, fontSize: 12, color: "#6b7db3", textAlign: "center" }}>
              📋 Os 4 melhores colocados da fase de liga avançam para o mata-mata
            </div>

            {/* Confronto direto entre times empatados em pontos */}
            {(() => {
              const empates = []
              for (let i = 0; i < classificacao.length - 1; i++) {
                if (classificacao[i].pts === classificacao[i + 1].pts && classificacao[i].pts > 0) {
                  empates.push([classificacao[i], classificacao[i + 1]])
                }
              }
              if (empates.length === 0) return null
              return (
                <div style={{ marginBottom: 24 }}>
                  <div style={{ fontWeight: 700, color: "#ff9800", fontSize: 13, letterSpacing: 1, marginBottom: 10 }}>
                    ⚖️ DESEMPATE — CONFRONTO DIRETO
                  </div>
                  {empates.map(([tA, tB], idx) => {
                    const cd = calcConfrontoDireto(tA.nome, tB.nome)
                    return (
                      <div key={idx} style={{ ...S.card, border: "1px solid #ff980055" }}>
                        <div style={{ fontSize: 11, color: "#6b7db3", marginBottom: 8 }}>
                          {tA.nome} e {tB.nome} empatados em {tA.pts} pts
                        </div>
                        {cd.jogos === 0 ? (
                          <div style={{ fontSize: 12, color: "#6b7db3" }}>Ainda não se enfrentaram nesta fase de liga</div>
                        ) : (
                          <>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                              <span style={{ fontWeight: 700, fontSize: 13 }}>{tA.nome}</span>
                              <span style={{ fontWeight: 800, fontSize: 15, color: "#FFD700" }}>{cd.golsA} x {cd.golsB}</span>
                              <span style={{ fontWeight: 700, fontSize: 13 }}>{tB.nome}</span>
                            </div>
                            <div style={{ fontSize: 11, color: "#8899cc", textAlign: "center" }}>
                              {cd.vitoriasA > cd.vitoriasB
                                ? `✅ ${tA.nome} leva vantagem no confronto direto`
                                : cd.vitoriasB > cd.vitoriasA
                                ? `✅ ${tB.nome} leva vantagem no confronto direto`
                                : cd.golsA !== cd.golsB
                                ? `✅ ${cd.golsA > cd.golsB ? tA.nome : tB.nome} leva vantagem por saldo no confronto`
                                : "Confronto direto também empatado — vale o próximo critério"}
                              {cd.jogos < 2 && " (faltando jogo de volta)"}
                            </div>
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            })()}

            {/* Semifinais */}
            <div style={{ fontWeight: 700, color: "#FFD700", fontSize: 13, letterSpacing: 1, marginBottom: 10 }}>SEMIFINAIS (29+1+29 min)</div>

            {MATA_MATA.filter(f => f.fase.includes("Semi")).slice(0,1).map((fase, fi) => (
              <div key={fi}>
                {fase.jogos.map((jogo, ji) => (
                  <div key={ji} style={{ ...S.card, marginBottom: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <div style={{ fontSize: 11, color: "#6b7db3" }}>SEMI {ji + 1} — ida {fase.data} / volta 18/09</div>
                      <div style={{ fontSize: 11, color: "#FFD700" }}>⏰ {jogo[2]}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16 }}>
                      <div style={{ fontWeight: 800, fontSize: 18, color: "#FFD700" }}>{jogo[0]}</div>
                      <div style={{ color: "#6b7db3", fontSize: 14 }}>x</div>
                      <div style={{ fontWeight: 800, fontSize: 18, color: "#FFD700" }}>{jogo[1]}</div>
                    </div>
                  </div>
                ))}
              </div>
            ))}

            {/* Final */}
            <div style={{ fontWeight: 700, color: "#FFD700", fontSize: 13, letterSpacing: 1, marginBottom: 10, marginTop: 8 }}>FINAL (30+1+30 min)</div>
            {MATA_MATA.filter(f => f.fase === "Final").map((fase, fi) => (
              <div key={fi} style={{
                background: "linear-gradient(135deg, #1a1f3a, #0d1228)", border: "1px solid #FFD700AA",
                borderRadius: 10, padding: 20, textAlign: "center"
              }}>
                <div style={{ fontSize: 11, color: "#6b7db3", marginBottom: 6 }}>📅 {fase.data} • ⏰ {fase.jogos[0][2]}</div>
                <div style={{ fontSize: 28, marginBottom: 8 }}>🏆</div>
                <div style={{ fontSize: 13, color: "#6b7db3" }}>Vencedor Semi 1 <span style={{ color: "#FFD700" }}>x</span> Vencedor Semi 2</div>
              </div>
            ))}
          </div>
        )}

        {/* REGRAS */}
        {tab === 7 && (
          <div>
            <div style={S.card}>
              <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 4 }}>LOCAL E HORÁRIO</div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>📍 {REGRAS.local}</div>
            </div>

            <div style={S.card}>
              <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 4 }}>INVESTIMENTO</div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>💵 {REGRAS.investimento}</div>
            </div>

            <div style={S.card}>
              <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 4 }}>FORMATO</div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{REGRAS.formato}</div>
            </div>

            <div style={S.card}>
              <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 8 }}>PONTUAÇÃO</div>
              <div style={{ display: "flex", gap: 16 }}>
                <div><span style={{ color: "#4caf50", fontWeight: 800 }}>{REGRAS.pontuacao.vitoria}</span> <span style={{ fontSize: 12, color: "#6b7db3" }}>vitória</span></div>
                <div><span style={{ color: "#ff9800", fontWeight: 800 }}>{REGRAS.pontuacao.empate}</span> <span style={{ fontSize: 12, color: "#6b7db3" }}>empate</span></div>
                <div><span style={{ color: "#f44336", fontWeight: 800 }}>{REGRAS.pontuacao.derrota}</span> <span style={{ fontSize: 12, color: "#6b7db3" }}>derrota</span></div>
              </div>
            </div>

            <div style={S.card}>
              <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 8 }}>CRITÉRIOS DE DESEMPATE</div>
              {REGRAS.desempate.map((d, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", fontSize: 13 }}>
                  <span style={{ color: "#FFD700", fontWeight: 700, fontSize: 11 }}>{i + 1}º</span>
                  <span>{d}</span>
                </div>
              ))}
            </div>

            <div style={{ ...S.card, border: "1px solid #FFD70044" }}>
              <div style={{ fontSize: 11, color: "#FFD700", letterSpacing: 1, marginBottom: 8, fontWeight: 700 }}>🏅 PREMIAÇÕES</div>
              {REGRAS.premiacoes.map((p, i) => (
                <div key={i} style={{ fontSize: 13, padding: "4px 0", borderBottom: i < REGRAS.premiacoes.length - 1 ? "1px solid #1e2d5a" : "none" }}>{p}</div>
              ))}
            </div>

            <div style={{ ...S.card, border: "1px solid #f4433655" }}>
              <div style={{ fontSize: 11, color: "#f44336", letterSpacing: 1, marginBottom: 8, fontWeight: 700 }}>⚠️ REGRA DE W.O.</div>
              <div style={{ fontSize: 13, marginBottom: 10, lineHeight: 1.5 }}>{REGRAS.wo.descricao}</div>
              <div style={{ fontSize: 12, color: "#8899cc", marginBottom: 6 }}>
                <strong>Mínimo de jogadores:</strong> {REGRAS.wo.minimoJogadores} (incluindo goleiro)
              </div>
              <div style={{ fontSize: 12, color: "#8899cc", marginBottom: 6 }}>
                <strong>Placar:</strong> {REGRAS.wo.placarWO}
              </div>
              <div style={{ fontSize: 12, color: "#8899cc" }}>
                <strong>Reforços:</strong> {REGRAS.wo.reforco}
              </div>
            </div>

            <div style={S.card}>
              <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 4 }}>TOLERÂNCIA DE ATRASO</div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>⏰ {REGRAS.tolerancia}</div>
            </div>

            <div style={S.card}>
              <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 4 }}>ARBITRAGEM</div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>🧑‍⚖️ {REGRAS.arbitragem}</div>
            </div>

            <div style={{ ...S.card, border: "1px solid #4caf5055" }}>
              <div style={{ fontSize: 11, color: "#4caf50", letterSpacing: 1, marginBottom: 4, fontWeight: 700 }}>🤝 FAIR PLAY</div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{REGRAS.fairplay}</div>
            </div>
          </div>
        )}

        {/* FOTOS */}
        {tab === 8 && (
          <div>
            {isAdmin && (
              <div style={{ background: "#0d1228", borderRadius: 10, padding: 14, marginBottom: 20 }}>
                <div style={{ fontWeight: 700, marginBottom: 10, fontSize: 13, color: "#FFD700" }}>📸 Adicionar Foto</div>
                <select value={rodadaFotoSelecionada} onChange={e => setRodadaFotoSelecionada(parseInt(e.target.value))} style={S.select}>
                  {RODADAS.map(r => <option key={r.rodada} value={r.rodada}>Rodada {r.rodada} ({r.data})</option>)}
                </select>
                <input placeholder="Cole o link da imagem (URL)" value={novaFotoUrl} onChange={e => setNovaFotoUrl(e.target.value)}
                  style={{ ...S.select, marginBottom: 8 }} />
                <input placeholder="Legenda (opcional)" value={novaFotoLegenda} onChange={e => setNovaFotoLegenda(e.target.value)}
                  style={{ ...S.select, marginBottom: 8 }} />
                <button onClick={adicionarFoto} style={S.btn}>+ Adicionar Foto</button>
                <div style={{ fontSize: 10, color: "#6b7db3", marginTop: 8 }}>
                  💡 Dica: suba a foto no Google Fotos, Imgur ou WhatsApp Web e cole o link direto da imagem aqui.
                </div>
              </div>
            )}

            {Object.keys(fotos).length === 0 ? (
              <div style={S.empty}><div style={{ fontSize: 48, marginBottom: 12 }}>📸</div><div>Nenhuma foto adicionada ainda</div></div>
            ) : (
              [...RODADAS].reverse().map(r => {
                const fotosRodada = fotos[r.rodada]
                if (!fotosRodada) return null
                return (
                  <div key={r.rodada} style={{ marginBottom: 24 }}>
                    <div style={{ fontWeight: 700, color: "#FFD700", fontSize: 13, letterSpacing: 1, marginBottom: 10 }}>
                      RODADA {r.rodada} • {r.data}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      {Object.entries(fotosRodada).map(([fotoId, foto]) => (
                        <div key={fotoId} style={{ position: "relative", borderRadius: 10, overflow: "hidden", border: "1px solid #1e2d5a" }}>
                          <img src={foto.url} alt={foto.legenda || "Foto da rodada"} style={{ width: "100%", height: 140, objectFit: "cover", display: "block" }} />
                          {foto.legenda && (
                            <div style={{ padding: "6px 8px", fontSize: 11, color: "#8899cc", background: "#111827" }}>{foto.legenda}</div>
                          )}
                          {isAdmin && (
                            <button onClick={() => removerFoto(r.rodada, fotoId)}
                              style={{ position: "absolute", top: 6, right: 6, background: "rgba(0,0,0,0.6)", border: "none", borderRadius: 6, color: "#f44336", width: 24, height: 24, cursor: "pointer", fontSize: 14 }}
                            >✕</button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>

      {/* MODAL PERFIL DO JOGADOR */}
      {jogadorSelecionado && (() => {
        const j = jogadorSelecionado
        const time = TIMES.find(t => t.id === j.time)
        const corTime = !time || time?.cor === "#FFFFFF" || time?.cor === "#000000" ? "#8899cc" : time?.cor
        const artMap = calcArtilheiros()
        const assMap = calcAssistencias()
        const mvpMap = calcMvps()
        const golsTotal = artMap.find(a => a.nome === j.nome)?.gols || 0
        const assistsTotal = assMap.find(a => a.nome === j.nome)?.assists || 0
        const mvpsTotal = mvpMap.find(m => m.nome === j.nome)?.count || 0
        const notaMedia = notasGerais.find(n => n.nome === j.nome)?.media

        // jogos disputados (partidas onde o time jogou)
        const jogosDoTime = Object.values(resultados).filter(r =>
          r?.placar && (r.casa === time?.nome || r.fora === time?.nome)
        )
        const totalJogos = jogosDoTime.length
        const mediaGols = totalJogos > 0 ? (golsTotal / totalJogos).toFixed(2) : "0.00"
        const mediaAssists = totalJogos > 0 ? (assistsTotal / totalJogos).toFixed(2) : "0.00"

        // partidas com gol do jogador
        const golsPorPartida = Object.entries(Object.fromEntries(
          Object.entries(gols).map(([key, lista]) => [
            key,
            Array.isArray(lista) ? lista.filter(g => g.jogador === j.nome).length : 0
          ]).filter(([, v]) => v > 0)
        ))

        // historico de partidas
        const historico = Object.entries(resultados)
          .filter(([, r]) => r?.placar && (r.casa === time?.nome || r.fora === time?.nome))
          .sort((a, b) => {
            const ra = parseInt(a[0].split('-')[0])
            const rb = parseInt(b[0].split('-')[0])
            return rb - ra
          })
          .slice(0, 5)

        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.9)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 16 }}>
            <div style={{ background: "#111827", border: `1px solid ${corTime}55`, borderRadius: 16, width: "100%", maxWidth: 420, maxHeight: "90vh", overflowY: "auto" }}>
              <div style={{ padding: 20 }}>
                {/* Header */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
                  <div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: "#fff" }}>{j.nome}</div>
                    <div style={{ fontSize: 12, color: corTime, marginTop: 2 }}>{time?.nome || "Goleiro sem time fixo"}</div>
                    {j.funcao !== "Jogador" && (
                      <div style={{ fontSize: 11, color: "#FFD700", marginTop: 4, border: "1px solid #FFD70055", borderRadius: 4, padding: "2px 7px", display: "inline-block" }}>{j.funcao}</div>
                    )}
                  </div>
                  <button onClick={() => setJogadorSelecionado(null)}
                    style={{ background: "none", border: "none", color: "#6b7db3", fontSize: 22, cursor: "pointer" }}>✕</button>
                </div>

                {/* Stats principais */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8, marginBottom: 20 }}>
                  {[
                    { label: "Gols", value: golsTotal, icon: "⚽", cor: "#FFD700" },
                    { label: "Assists", value: assistsTotal, icon: "🎯", cor: "#6CABDD" },
                    { label: "MVPs", value: mvpsTotal, icon: "🌟", cor: "#c084fc" },
                    { label: "Jogos", value: totalJogos, icon: "📅", cor: "#4caf50" },
                    { label: "Nota", value: notaMedia ? notaMedia.toFixed(1) : "-", icon: "10", cor: "#22c55e" },
                  ].map(s => (
                    <div key={s.label} style={{ background: "#0d1228", borderRadius: 10, padding: "12px 8px", textAlign: "center" }}>
                      <div style={{ fontSize: 18 }}>{s.icon}</div>
                      <div style={{ fontWeight: 800, fontSize: 20, color: s.cor }}>{s.value}</div>
                      <div style={{ fontSize: 10, color: "#6b7db3" }}>{s.label}</div>
                    </div>
                  ))}
                </div>

                {/* Médias */}
                <div style={{ background: "#0d1228", borderRadius: 10, padding: 14, marginBottom: 20 }}>
                  <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 10 }}>MÉDIAS POR JOGO</div>
                  <div style={{ display: "flex", justifyContent: "space-around" }}>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontWeight: 800, fontSize: 18, color: "#FFD700" }}>{mediaGols}</div>
                      <div style={{ fontSize: 11, color: "#6b7db3" }}>gols/jogo</div>
                    </div>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontWeight: 800, fontSize: 18, color: "#6CABDD" }}>{mediaAssists}</div>
                      <div style={{ fontSize: 11, color: "#6b7db3" }}>assists/jogo</div>
                    </div>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontWeight: 800, fontSize: 18, color: "#4caf50" }}>{totalJogos > 0 ? (golsTotal + assistsTotal).toFixed(0) : 0}</div>
                      <div style={{ fontSize: 11, color: "#6b7db3" }}>contribuições</div>
                    </div>
                  </div>
                </div>

                {/* Últimas partidas */}
                {historico.length > 0 && (
                  <div>
                    <div style={{ fontSize: 11, color: "#6b7db3", letterSpacing: 1, marginBottom: 8 }}>ÚLTIMAS PARTIDAS DO TIME</div>
                    {historico.map(([key, r]) => {
                      const ehCasa = r.casa === time?.nome
                      const adversario = ehCasa ? r.fora : r.casa
                      const golsTime = parseInt(ehCasa ? r.placar.casa : r.placar.fora) || 0
                      const golsAdv = parseInt(ehCasa ? r.placar.fora : r.placar.casa) || 0
                      const resultado = golsTime > golsAdv ? "V" : golsTime < golsAdv ? "D" : "E"
                      const corRes = resultado === "V" ? "#4caf50" : resultado === "D" ? "#f44336" : "#ff9800"
                      const golsNaPartida = Array.isArray(gols[key]) ? gols[key].filter(g => g.jogador === j.nome).length : 0
                      const assistsNaPartida = Array.isArray(assistencias[key]) ? assistencias[key].filter(a => a.jogador === j.nome).length : 0
                      const mvpNaPartida = mvps[key] === j.nome
                      return (
                        <div key={key} style={{ ...S.card, display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                          <div style={{ width: 22, height: 22, borderRadius: 5, background: corRes + "33", color: corRes, fontWeight: 800, fontSize: 11, display: "flex", alignItems: "center", justifyContent: "center" }}>{resultado}</div>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 12, fontWeight: 600 }}>{adversario}</div>
                            <div style={{ fontSize: 10, color: "#6b7db3" }}>{golsTime} x {golsAdv}</div>
                          </div>
                          <div style={{ display: "flex", gap: 6, fontSize: 11 }}>
                            {golsNaPartida > 0 && <span style={{ color: "#FFD700" }}>⚽{golsNaPartida}</span>}
                            {assistsNaPartida > 0 && <span style={{ color: "#6CABDD" }}>🎯{assistsNaPartida}</span>}
                            {mvpNaPartida && <span>🌟</span>}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
                {historico.length === 0 && (
                  <div style={{ textAlign: "center", color: "#6b7db3", padding: 20, fontSize: 13 }}>
                    Nenhuma partida registrada ainda
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      })()}

      {/* MODAL VOTACAO */}
      {modalVotacao && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.9)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 220, padding: 16 }}>
          <div style={{ background: "#111827", border: "1px solid #22c55e55", borderRadius: 16, width: "100%", maxWidth: 440, maxHeight: "90vh", overflowY: "auto", padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#22c55e" }}>Votação do Jogo</div>
                <div style={{ fontSize: 12, color: "#8899cc", marginTop: 4 }}>{modalVotacao.casa} x {modalVotacao.fora}</div>
              </div>
              <button onClick={() => setModalVotacao(null)}
                style={{ background: "none", border: "none", color: "#6b7db3", fontSize: 22, cursor: "pointer" }}>x</button>
            </div>

            <input
              placeholder="CPF para controlar voto único"
              value={cpfVotacao}
              onChange={e => setCpfVotacao(formatarCPF(e.target.value))}
              inputMode="numeric"
              maxLength={14}
              style={S.select}
            />

            <div style={{ fontSize: 11, color: "#6b7db3", marginBottom: 10 }}>
              Dê notas de 0 a 10. A maior média vira o MVP automático, mas o admin ainda pode trocar na súmula.
            </div>

            {modalVotacao.jogadores.map(j => (
              <div key={j.nome} style={{ display: "grid", gridTemplateColumns: "1fr 82px", gap: 10, alignItems: "center", padding: "8px 0", borderBottom: "1px solid #1e2d5a" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{j.nome}</div>
                  <div style={{ fontSize: 10, color: "#6b7db3" }}>{TIMES.find(t => t.id === getTimeDoJogador(j.nome, modalVotacao.rodada))?.nome || "Goleiro"}</div>
                </div>
                <input
                  type="number"
                  min="0"
                  max="10"
                  step="0.5"
                  value={notasVotacao[j.nome] ?? ""}
                  onChange={e => {
                    const valor = e.target.value
                    if (valor === "" || (Number(valor) >= 0 && Number(valor) <= 10)) {
                      setNotasVotacao(prev => ({ ...prev, [j.nome]: valor }))
                    }
                  }}
                  style={{ ...S.select, marginBottom: 0, textAlign: "center" }}
                />
              </div>
            ))}

            {votoErro && <div style={{ color: "#f44336", fontSize: 12, marginTop: 12 }}>{votoErro}</div>}
            <button onClick={salvarVoto} style={{ ...S.btnSalvar, marginTop: 16, background: "linear-gradient(135deg, #22c55e, #86efac)" }}>
              Enviar Voto
            </button>
          </div>
        </div>
      )}

      {/* MODAL ADMIN */}
      {modalJogo && isAdmin && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
          <div style={{ background: "#111827", border: "1px solid #1e2d5a", borderRadius: 16, width: "100%", maxWidth: 460, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ padding: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                <div style={{ fontWeight: 800, fontSize: 16 }}>📋 Súmula do Jogo</div>
                <button onClick={() => setModalJogo(null)} style={{ background: "none", border: "none", color: "#6b7db3", fontSize: 20, cursor: "pointer" }}>✕</button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
                <div style={{ flex: 1, textAlign: "center" }}>
                  <div style={{ fontWeight: 700, marginBottom: 8, color: getTimeByNome(modalJogo.casa)?.cor }}>{modalJogo.casa}</div>
                  <input type="number" min="0" value={placar.casa} onChange={e => setPlacar(p => ({ ...p, casa: e.target.value }))}
                    style={{ width: 60, textAlign: "center", fontSize: 28, fontWeight: 800, background: "#1a1f3a", border: "2px solid #1e2d5a", borderRadius: 8, color: "#FFD700", padding: "8px 0" }} />
                </div>
                <div style={{ color: "#6b7db3", fontSize: 20, fontWeight: 700 }}>x</div>
                <div style={{ flex: 1, textAlign: "center" }}>
                  <div style={{ fontWeight: 700, marginBottom: 8, color: getTimeByNome(modalJogo.fora)?.cor }}>{modalJogo.fora}</div>
                  <input type="number" min="0" value={placar.fora} onChange={e => setPlacar(p => ({ ...p, fora: e.target.value }))}
                    style={{ width: 60, textAlign: "center", fontSize: 28, fontWeight: 800, background: "#1a1f3a", border: "2px solid #1e2d5a", borderRadius: 8, color: "#FFD700", padding: "8px 0" }} />
                </div>
              </div>
              <button
                onClick={() => setPlacar(contarGolsPorTime(golsPartida, modalJogo.casa, modalJogo.fora))}
                style={{ ...S.btn, background: "#1e2d5a", color: "#FFD700", marginBottom: 16 }}
              >
                Recalcular placar pelos gols
              </button>

              <div style={{ background: "#0d1228", borderRadius: 10, padding: 14, marginBottom: 16 }}>
                <div style={{ fontWeight: 700, marginBottom: 12, fontSize: 13, color: "#FFD700" }}>⚽ Lances da Súmula</div>
                <select value={formGol.jogador} onChange={e => setFormGol(f => ({ ...f, jogador: e.target.value }))} style={S.select}>
                  <option value="">Quem fez o gol?</option>
                  {todosJogadores.map(j => <option key={j.nome} value={j.nome}>{j.nome} ({TIMES.find(t => t.id === j.time)?.nome})</option>)}
                </select>
                <select value={formGol.assistencia} onChange={e => setFormGol(f => ({ ...f, assistencia: e.target.value }))} style={S.select}>
                  <option value="">Assistência? (opcional)</option>
                  {todosJogadores.filter(j => j.nome !== formGol.jogador).map(j => <option key={j.nome} value={j.nome}>{j.nome}</option>)}
                </select>
                <button onClick={salvarGol} style={S.btn}>+ Adicionar Lance</button>
              </div>
              {golsPartida.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontWeight: 600, fontSize: 12, color: "#6b7db3", marginBottom: 8 }}>GOLS E ASSISTÊNCIAS</div>
                  {golsPartida.map((g, i) => {
                    const t = TIMES.find(t => t.id === g.time)
                    return (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderBottom: "1px solid #1e2d5a", fontSize: 13 }}>
                        <span>⚽</span>
                        <div style={{ flex: 1 }}>
                          <div><span style={{ fontWeight: 600 }}>{g.jogador}</span> <span style={{ fontSize: 11, color: t?.cor }}>{t?.nome}</span></div>
                          {g.assistencia && <div style={{ fontSize: 11, color: "#6CABDD" }}>Assistência: {g.assistencia}</div>}
                        </div>
                        <button onClick={() => removerGol(i)}
                          style={{ marginLeft: "auto", background: "none", border: "none", color: "#f44336", cursor: "pointer", fontSize: 16 }}>✕</button>
                      </div>
                    )
                  })}
                </div>
              )}
              <div style={{ background: "#0d1228", borderRadius: 10, padding: 14, marginBottom: 16 }}>
                <div style={{ fontWeight: 700, marginBottom: 12, fontSize: 13, color: "#ff9800" }}>🟨 Cartões</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 8 }}>
                  <select value={formCartao.jogador} onChange={e => setFormCartao(f => ({ ...f, jogador: e.target.value }))} style={S.select}>
                    <option value="">Jogador</option>
                    {todosJogadores.map(j => <option key={j.nome} value={j.nome}>{j.nome}</option>)}
                  </select>
                  <select value={formCartao.tipo} onChange={e => setFormCartao(f => ({ ...f, tipo: e.target.value }))} style={S.select}>
                    <option value="amarelo">Amarelo</option>
                    <option value="vermelho">Vermelho</option>
                  </select>
                </div>
                <button onClick={adicionarCartao} style={{ ...S.btn, background: "#ff9800" }}>+ Adicionar Cartão</button>
                {cartoesPartida.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    {cartoesPartida.map((c, i) => {
                      const t = TIMES.find(t => t.id === c.time)
                      return (
                        <div key={`${c.jogador}-${i}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderBottom: "1px solid #1e2d5a", fontSize: 13 }}>
                          <span>{c.tipo === "vermelho" ? "🟥" : "🟨"}</span>
                          <span style={{ fontWeight: 600 }}>{c.jogador}</span>
                          <span style={{ fontSize: 11, color: t?.cor }}>{t?.nome}</span>
                          <button onClick={() => removerCartao(i)}
                            style={{ marginLeft: "auto", background: "none", border: "none", color: "#f44336", cursor: "pointer", fontSize: 16 }}>✕</button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div style={{ background: "#0d1228", borderRadius: 10, padding: 14, marginBottom: 16 }}>
                <div style={{ fontWeight: 700, marginBottom: 12, fontSize: 13, color: "#6CABDD" }}>📌 Ocorrências</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                  <button onClick={() => adicionarOcorrencia(`W.O. para ${modalJogo.casa}`)} style={{ padding: "6px 8px", background: "none", border: "1px solid #1e2d5a", borderRadius: 6, color: "#FFD700", fontSize: 11, cursor: "pointer" }}>W.O. {modalJogo.casa}</button>
                  <button onClick={() => adicionarOcorrencia(`W.O. para ${modalJogo.fora}`)} style={{ padding: "6px 8px", background: "none", border: "1px solid #1e2d5a", borderRadius: 6, color: "#FFD700", fontSize: 11, cursor: "pointer" }}>W.O. {modalJogo.fora}</button>
                  <button onClick={() => adicionarOcorrencia("Atraso registrado")} style={{ padding: "6px 8px", background: "none", border: "1px solid #1e2d5a", borderRadius: 6, color: "#6CABDD", fontSize: 11, cursor: "pointer" }}>Atraso</button>
                </div>
                <input placeholder="Outra ocorrência" value={novaOcorrencia} onChange={e => setNovaOcorrencia(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && adicionarOcorrencia()}
                  style={S.select} />
                <button onClick={() => adicionarOcorrencia()} style={S.btn}>+ Adicionar Ocorrência</button>
                {ocorrenciasPartida.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    {ocorrenciasPartida.map((o, i) => (
                      <div key={`${o}-${i}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderBottom: "1px solid #1e2d5a", fontSize: 13 }}>
                        <span>📌</span>
                        <span style={{ flex: 1 }}>{o}</span>
                        <button onClick={() => removerOcorrencia(i)}
                          style={{ marginLeft: "auto", background: "none", border: "none", color: "#f44336", cursor: "pointer", fontSize: 16 }}>✕</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ marginBottom: 20 }}>
                <div style={{ fontWeight: 700, marginBottom: 8, fontSize: 13, color: "#6CABDD" }}>📝 Observações da Súmula</div>
                <textarea
                  placeholder="W.O., cartões, atraso, ocorrência ou observação da partida"
                  value={sumulaObservacoes}
                  onChange={e => setSumulaObservacoes(e.target.value)}
                  rows={3}
                  style={{ ...S.select, resize: "vertical", minHeight: 78 }}
                />
              </div>
              <div style={{ marginBottom: 20 }}>
                <div style={{ fontWeight: 700, marginBottom: 8, fontSize: 13, color: "#c084fc" }}>🌟 MVP da Partida</div>
                {mvpAutomaticoModal && (
                  <div style={{ background: "#c084fc18", border: "1px solid #c084fc55", borderRadius: 8, padding: 10, marginBottom: 8, fontSize: 12, color: "#d8b4fe", display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ flex: 1 }}>MVP automático pela votação: <strong>{mvpAutomaticoModal}</strong></span>
                    <button onClick={() => setMvpSelecionado(mvpAutomaticoModal)}
                      style={{ background: "#c084fc", border: "none", borderRadius: 6, padding: "5px 8px", color: "#0a0e1a", fontWeight: 800, cursor: "pointer", fontSize: 11 }}>
                      Usar
                    </button>
                  </div>
                )}
                <select value={mvpSelecionado} onChange={e => setMvpSelecionado(e.target.value)} style={S.select}>
                  <option value="">Selecionar MVP</option>
                  {todosJogadores.map(j => <option key={j.nome} value={j.nome}>{j.nome} ({TIMES.find(t => t.id === getTimeDoJogador(j.nome, modalJogo.rodada))?.nome || "Goleiro"})</option>)}
                </select>
              </div>
              <button onClick={salvarPartida} style={S.btnSalvar}>💾 Salvar Súmula e Atualizar Tudo</button>
              {sumulas[modalJogo.key] && (
                <button onClick={excluirSumula}
                  style={{ width: "100%", marginTop: 10, padding: "10px", background: "none", border: "1px solid #f44336", borderRadius: 8, color: "#f44336", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>
                  Excluir Súmula
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
