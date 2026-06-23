import React, { useState, useEffect, useRef } from 'react';
import { chatService } from '../services/api';
import { FaRobot, FaPaperPlane, FaFileAlt, FaDatabase, FaUpload, FaTrash, FaCheck, FaTimes, FaSpinner } from 'react-icons/fa';

export default function Chat() {
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState([
    {
      sender: 'bot',
      text: 'Olá! Eu sou o FutShop Copilot, seu assistente inteligente. \n\nPosso te ajudar a navegar pelo sistema, tirar dúvidas sobre a documentação do projeto ou consultar preços e disponibilidade de produtos da nossa loja virtual. \n\nUse a barra lateral para selecionar quais arquivos e bases de dados eu devo utilizar como contexto nas minhas respostas!'
    }
  ]);
  const [availableFiles, setAvailableFiles] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [includeProducts, setIncludeProducts] = useState(true);
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [error, setError] = useState(null);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  // Rolagem automática do chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history, loading]);

  // Carregar arquivos de documentação do backend
  useEffect(() => {
    async function loadFiles() {
      setLoadingFiles(true);
      try {
        const response = await chatService.getAvailableFiles();
        if (response.data && response.data.files) {
          setAvailableFiles(response.data.files);
        }
      } catch (err) {
        console.error('Erro ao carregar arquivos de documentação:', err);
        setError('Não foi possível carregar os arquivos de documentação da API.');
      } finally {
        setLoadingFiles(false);
      }
    }
    loadFiles();
  }, []);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!message.trim() || loading) return;

    const userMessage = message;
    setMessage('');
    setLoading(true);
    setError(null);

    // Adicionar mensagem do usuário ao histórico
    setHistory((prev) => [...prev, { sender: 'user', text: userMessage }]);

    try {
      const payload = {
        message: userMessage,
        history: history.slice(1), // Exclui a mensagem de boas-vindas inicial para otimizar tokens
        selectedFiles,
        includeProducts,
        uploadedFiles: uploadedFiles.map(f => ({ name: f.name, content: f.content }))
      };

      const response = await chatService.sendMessage(payload);
      
      if (response.data && response.data.success) {
        setHistory((prev) => [...prev, { sender: 'bot', text: response.data.message }]);
      } else {
        throw new Error(response.data?.error || 'Erro desconhecido');
      }
    } catch (err) {
      console.error('Erro ao enviar mensagem:', err);
      setError('Erro ao obter resposta do assistente. Por favor, tente novamente.');
      setHistory((prev) => [
        ...prev,
        { 
          sender: 'bot', 
          text: '⚠️ Desculpe, encontrei um erro ao processar sua pergunta. Verifique se o servidor backend está ativo e a chave API está configurada no `.env`.' 
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Selecionar/Deselecionar arquivo do sistema
  const toggleFileSelection = (fileName) => {
    if (selectedFiles.includes(fileName)) {
      setSelectedFiles(prev => prev.filter(name => name !== fileName));
    } else {
      setSelectedFiles(prev => [...prev, fileName]);
    }
  };

  // Upload de arquivo customizado
  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 200 * 1024) { // Limite de 200KB para arquivos de texto simples
      alert('O arquivo é muito grande! Por favor, selecione um arquivo de até 200KB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target.result;
      setUploadedFiles(prev => [
        ...prev,
        { id: Date.now(), name: file.name, content }
      ]);
    };
    reader.readAsText(file);
    e.target.value = ''; // Reset file input
  };

  const removeUploadedFile = (id) => {
    setUploadedFiles(prev => prev.filter(f => f.id !== id));
  };

  const formatBytes = (bytes) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // Analisador inline simples de markdown para exibir negritos, blocos de código e listas
  const parseInlineMarkdown = (text) => {
    let parts = [text];
    
    // Processa negritos (**texto**)
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return part;
      const splitParts = part.split(/(\*\*.*?\*\*)/g);
      return splitParts.map(sp => {
        if (sp.startsWith('**') && sp.endsWith('**')) {
          return <strong key={sp} className="font-semibold text-gray-900">{sp.slice(2, -2)}</strong>;
        }
        return sp;
      });
    });

    // Processa código em linha (`código`)
    parts = parts.flatMap(part => {
      if (typeof part !== 'string') return part;
      const splitParts = part.split(/(`.*?`)/g);
      return splitParts.map(sp => {
        if (sp.startsWith('`') && sp.endsWith('`')) {
          return <code key={sp} className="bg-gray-100 text-red-600 px-1 py-0.5 rounded font-mono text-xs">{sp.slice(1, -1)}</code>;
        }
        return sp;
      });
    });

    return parts;
  };

  // Analisador de blocos de Markdown: código, tabelas, cabeçalhos, listas
  const formatMessageText = (text) => {
    if (!text) return '';
    
    const parts = text.split(/(```[\s\S]*?```)/g);
    
    return parts.map((part, index) => {
      if (part.startsWith('```')) {
        const code = part.replace(/```[a-zA-Z]*\n?|```$/g, '');
        return (
          <pre key={index} className="bg-gray-800 text-gray-100 p-3 rounded my-2 overflow-x-auto text-xs font-mono whitespace-pre-wrap">
            {code}
          </pre>
        );
      }
      
      const lines = part.split('\n');
      let insideTable = false;
      let tableHeaders = [];
      let tableRows = [];
      const resultElements = [];

      for (let lIndex = 0; lIndex < lines.length; lIndex++) {
        const line = lines[lIndex];

        // Processamento de tabela Markdown
        if (line.trim().startsWith('|')) {
          const cells = line.split('|').map(c => c.trim()).filter((c, i, a) => i > 0 && i < a.length - 1);
          if (line.includes('---')) {
            continue; // linha de separação
          }
          if (!insideTable) {
            insideTable = true;
            tableHeaders = cells;
            continue;
          } else {
            tableRows.push(cells);
            continue;
          }
        } else if (insideTable) {
          insideTable = false;
          const currentHeaders = [...tableHeaders];
          const currentRows = [...tableRows];
          tableHeaders = [];
          tableRows = [];
          resultElements.push(
            <div key={`table-${lIndex}`} className="overflow-x-auto my-3">
              <table className="min-w-full divide-y divide-gray-200 border border-gray-200 rounded">
                <thead className="bg-gray-100">
                  <tr>
                    {currentHeaders.map((h, i) => (
                      <th key={i} className="px-3 py-1.5 text-left text-xs font-semibold text-gray-700 uppercase border-b">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-150">
                  {currentRows.map((row, rIndex) => (
                    <tr key={rIndex} className={rIndex % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                      {row.map((cell, cIndex) => (
                        <td key={cIndex} className="px-3 py-1.5 text-xs text-gray-600 border-b">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        // Títulos
        if (line.startsWith('### ')) {
          resultElements.push(<h4 key={lIndex} className="text-sm font-bold text-gray-800 mt-3 mb-1">{parseInlineMarkdown(line.substring(4))}</h4>);
          continue;
        }
        if (line.startsWith('## ')) {
          resultElements.push(<h3 key={lIndex} className="text-base font-bold text-gray-800 mt-4 mb-1.5">{parseInlineMarkdown(line.substring(3))}</h3>);
          continue;
        }
        if (line.startsWith('# ')) {
          resultElements.push(<h2 key={lIndex} className="text-lg font-bold text-gray-900 mt-4 mb-2">{parseInlineMarkdown(line.substring(2))}</h2>);
          continue;
        }

        // Listas
        if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
          resultElements.push(
            <ul key={lIndex} className="list-disc pl-5 my-0.5">
              <li className="text-xs text-gray-700">{parseInlineMarkdown(line.trim().substring(2))}</li>
            </ul>
          );
          continue;
        }

        // Linhas em branco
        if (line.trim() === '') {
          resultElements.push(<div key={lIndex} className="h-1.5"></div>);
          continue;
        }

        // Parágrafo Normal
        resultElements.push(
          <p key={lIndex} className="text-xs text-gray-700 leading-relaxed my-0.5">
            {parseInlineMarkdown(line)}
          </p>
        );
      }

      // Fechar tabela se o texto acabar nela
      if (insideTable) {
        resultElements.push(
          <div key="table-end" className="overflow-x-auto my-3">
            <table className="min-w-full divide-y divide-gray-200 border border-gray-200 rounded">
              <thead className="bg-gray-100">
                <tr>
                  {tableHeaders.map((h, i) => (
                    <th key={i} className="px-3 py-1.5 text-left text-xs font-semibold text-gray-700 uppercase border-b">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-150">
                {tableRows.map((row, rIndex) => (
                  <tr key={rIndex} className={rIndex % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                    {row.map((cell, cIndex) => (
                      <td key={cIndex} className="px-3 py-1.5 text-xs text-gray-600 border-b">{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      return <div key={index}>{resultElements}</div>;
    });
  };

  return (
    <div className="min-h-[calc(100vh-70px)] bg-gray-50 flex flex-col md:flex-row">
      
      {/* BARRA LATERAL: Configuração de Contexto */}
      <aside className="w-full md:w-80 bg-white border-b md:border-b-0 md:border-r border-gray-200 p-4 flex flex-col gap-6 overflow-y-auto">
        <div>
          <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2 mb-1">
            <FaRobot className="text-red-600" /> FutShop Copilot
          </h2>
          <p className="text-xs text-gray-500">Configure o contexto de conhecimento da IA para esta conversa.</p>
        </div>

        {/* Categoria 1: Banco de Dados */}
        <div className="border-t border-gray-100 pt-4">
          <h3 className="text-xs font-bold uppercase text-gray-400 tracking-wider flex items-center gap-2 mb-3">
            <FaDatabase className="text-blue-500" /> Banco de Dados
          </h3>
          <label className="flex items-center gap-3 p-2 rounded hover:bg-gray-50 cursor-pointer transition-colors border border-gray-100">
            <input 
              type="checkbox" 
              checked={includeProducts}
              onChange={() => setIncludeProducts(!includeProducts)}
              className="w-4 h-4 text-red-600 focus:ring-red-500 rounded border-gray-300"
            />
            <div>
              <p className="text-xs font-semibold text-gray-800">Conhecer Produtos</p>
              <p className="text-[10px] text-gray-500">Permite ler estoque, preços e categorias da loja.</p>
            </div>
          </label>
        </div>

        {/* Categoria 2: Documentos do Sistema */}
        <div className="border-t border-gray-100 pt-4">
          <div className="flex justify-between items-center mb-3">
            <h3 className="text-xs font-bold uppercase text-gray-400 tracking-wider flex items-center gap-2">
              <FaFileAlt className="text-red-500" /> Documentação Técnica
            </h3>
            {loadingFiles && <FaSpinner className="animate-spin text-xs text-gray-400" />}
          </div>

          {availableFiles.length === 0 ? (
            <p className="text-xs text-gray-400 italic">Nenhum arquivo encontrado.</p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {availableFiles.map((file) => {
                const isSelected = selectedFiles.includes(file.name);
                return (
                  <button
                    key={file.name}
                    onClick={() => toggleFileSelection(file.name)}
                    className={`w-full flex items-start gap-2 p-2 rounded text-left transition-all border ${
                      isSelected 
                        ? 'bg-red-50 border-red-200 text-red-700' 
                        : 'bg-white border-gray-100 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <div className={`mt-0.5 flex items-center justify-center w-3.5 h-3.5 rounded border ${
                      isSelected ? 'border-red-500 bg-red-500 text-white' : 'border-gray-300 bg-white'
                    }`}>
                      {isSelected && <FaCheck className="text-[8px]" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate">{file.title}</p>
                      <p className="text-[9px] text-gray-400 font-mono">{file.name} ({formatBytes(file.size)})</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Categoria 3: Carregar Arquivos Temporários */}
        <div className="border-t border-gray-100 pt-4 mb-2">
          <h3 className="text-xs font-bold uppercase text-gray-400 tracking-wider flex items-center gap-2 mb-3">
            <FaUpload className="text-green-500" /> Seus Arquivos (TXT, MD)
          </h3>
          
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 p-2 border-2 border-dashed border-gray-200 rounded-lg text-xs font-semibold text-gray-600 hover:border-red-300 hover:text-red-600 transition-all bg-gray-50 hover:bg-red-50/20"
          >
            <FaUpload /> Escolher Arquivo Local
          </button>
          <input 
            type="file" 
            ref={fileInputRef} 
            onChange={handleFileUpload} 
            accept=".txt,.md"
            className="hidden" 
          />

          {uploadedFiles.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {uploadedFiles.map((file) => (
                <div key={file.id} className="flex justify-between items-center p-2 bg-gray-50 border border-gray-100 rounded text-xs text-gray-700">
                  <div className="flex items-center gap-2 truncate flex-1 min-w-0">
                    <FaFileAlt className="text-green-600 flex-shrink-0" />
                    <span className="truncate font-medium">{file.name}</span>
                  </div>
                  <button 
                    onClick={() => removeUploadedFile(file.id)}
                    className="text-gray-400 hover:text-red-500 transition-colors p-1"
                    title="Remover arquivo"
                  >
                    <FaTrash className="text-[10px]" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* ÁREA DO CHAT PRINCIPAL */}
      <main className="flex-1 flex flex-col h-[calc(100vh-250px)] md:h-[calc(100vh-70px)] bg-gray-50">
        
        {/* Topbar do Chat */}
        <div className="bg-white border-b border-gray-200 px-6 py-3.5 flex justify-between items-center shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-red-600 text-white flex items-center justify-center shadow-sm">
              <FaRobot className="text-lg" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-gray-800">FutShop Copilot</h1>
              <p className="text-[10px] text-green-500 font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span> Ativo
              </p>
            </div>
          </div>
          <div className="text-xs text-gray-400 font-medium">
            {selectedFiles.length + (includeProducts ? 1 : 0) + uploadedFiles.length} fontes de contexto ativas
          </div>
        </div>

        {/* Histórico de Mensagens */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {history.map((msg, index) => {
            const isBot = msg.sender === 'bot';
            return (
              <div 
                key={index} 
                className={`flex gap-3 max-w-[85%] ${isBot ? 'mr-auto' : 'ml-auto flex-row-reverse'}`}
              >
                {isBot && (
                  <div className="w-7 h-7 rounded-full bg-red-100 text-red-600 flex items-center justify-center flex-shrink-0 shadow-xs">
                    <FaRobot className="text-xs" />
                  </div>
                )}
                <div 
                  className={`rounded-2xl px-4 py-3 shadow-xs border ${
                    isBot 
                      ? 'bg-white border-gray-150 text-gray-800' 
                      : 'bg-red-600 border-red-700 text-white'
                  }`}
                >
                  <div className="space-y-1.5 break-words">
                    {isBot ? formatMessageText(msg.text) : <p className="text-xs leading-relaxed">{msg.text}</p>}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Loader da IA */}
          {loading && (
            <div className="flex gap-3 max-w-[80%] mr-auto">
              <div className="w-7 h-7 rounded-full bg-red-100 text-red-600 flex items-center justify-center flex-shrink-0 shadow-xs">
                <FaRobot className="text-xs" />
              </div>
              <div className="bg-white border border-gray-150 rounded-2xl px-4 py-3 shadow-xs flex items-center gap-2">
                <FaSpinner className="animate-spin text-red-600 text-xs" />
                <span className="text-xs text-gray-400 font-semibold">Digitando...</span>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-xs font-semibold text-center max-w-md mx-auto">
              {error}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input de Mensagem */}
        <form onSubmit={handleSendMessage} className="p-4 bg-white border-t border-gray-200 shadow-lg">
          <div className="max-w-4xl mx-auto flex gap-3">
            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Pergunte-me algo sobre os produtos ou especificações do FutShop..."
              disabled={loading}
              className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-xs text-gray-700 focus:outline-none focus:bg-white focus:border-red-500 focus:ring-1 focus:ring-red-500 transition-all disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!message.trim() || loading}
              className="bg-red-600 hover:bg-red-700 text-white font-semibold rounded-xl px-5 py-3 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shadow-md hover:shadow-lg active:scale-95"
            >
              <FaPaperPlane className="text-xs" />
              <span className="hidden sm:inline text-xs">Enviar</span>
            </button>
          </div>
        </form>

      </main>

    </div>
  );
}
