const fs = require('fs');
const path = require('path');
const axios = require('axios');
const pool = require('../config/database');

const docDir = path.join(__dirname, '..', '..', '..', 'documentação');

// Listar arquivos de documentação disponíveis
exports.getAvailableFiles = async (req, res) => {
  try {
    if (!fs.existsSync(docDir)) {
      return res.json({ files: [] });
    }

    const files = fs.readdirSync(docDir)
      .filter(file => file.endsWith('.md') && file !== 'README.md')
      .map(file => {
        const filePath = path.join(docDir, file);
        const stats = fs.statSync(filePath);
        return {
          name: file,
          size: stats.size,
          // Extrai o título da primeira linha do arquivo Markdown, se houver
          title: getMarkdownTitle(filePath, file)
        };
      });

    res.json({ files });
  } catch (error) {
    console.error('Erro ao listar arquivos de documentação:', error);
    res.status(500).json({ error: 'Erro ao listar arquivos de documentação' });
  }
};

// Enviar mensagem para o chat com IA
exports.sendMessage = async (req, res) => {
  try {
    const { message, history = [], selectedFiles = [], includeProducts = false, uploadedFiles = [] } = req.body;

    if (!message) {
      return res.status(400).json({ error: 'A mensagem é obrigatória' });
    }

    // Verificar se chave do Gemini está configurada
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'your_gemini_api_key_here') {
      return simulateResponse(message, selectedFiles, includeProducts, uploadedFiles, res);
    }

    // 1. Coletar o contexto dos arquivos de documentação
    let contextParts = [];

    if (selectedFiles && selectedFiles.length > 0) {
      contextParts.push('=== DOCUMENTOS TÉCNICOS DO SISTEMA ===');
      for (const fileName of selectedFiles) {
        const safeName = path.basename(fileName);
        const filePath = path.join(docDir, safeName);
        if (fs.existsSync(filePath)) {
          const content = fs.readFileSync(filePath, 'utf-8');
          contextParts.push(`[Documento: ${safeName}]\n${content}`);
        }
      }
    }

    // 2. Coletar dados do banco de dados (produtos)
    if (includeProducts) {
      try {
        const productsResult = await pool.query('SELECT name, description, price, stock, category, team FROM products WHERE active = 1');
        if (productsResult.rows && productsResult.rows.length > 0) {
          contextParts.push('=== PRODUTOS NO BANCO DE DADOS DA LOJA ===');
          productsResult.rows.forEach(p => {
            contextParts.push(`- Nome: ${p.name} | Categoria: ${p.category} | Time: ${p.team} | Preço: R$ ${p.price.toFixed(2)} | Estoque: ${p.stock} un. | Descrição: ${p.description || 'Sem descrição'}`);
          });
        }
      } catch (dbError) {
        console.error('Erro ao buscar produtos para o contexto da IA:', dbError);
      }
    }

    // 3. Coletar arquivos carregados pelo usuário
    if (uploadedFiles && uploadedFiles.length > 0) {
      contextParts.push('=== ARQUIVOS ADICIONADOS PELO USUÁRIO ===');
      uploadedFiles.forEach(f => {
        contextParts.push(`[Arquivo do Usuário: ${f.name}]\n${f.content}`);
      });
    }

    // Construir o Prompt de Instruções do Sistema
    const systemPromptText = `Você é o "FutShop Copilot", um assistente virtual inteligente e prestativo integrado à plataforma FutShop (uma loja virtual focada em artigos de futebol).

Instruções para comportamento:
1. Responda de forma profissional, atenciosa e amigável em português.
2. Seu conhecimento é enriquecido pelos documentos e dados fornecidos no contexto do sistema. Use-os ativamente para responder às dúvidas do usuário sobre o projeto, sua arquitetura, requisitos ou produtos em estoque.
3. Se o usuário perguntar sobre estoque, preços ou produtos disponíveis, baseie sua resposta estritamente nos dados de produtos informados no contexto.
4. Se o usuário perguntar sobre requisitos funcionais, banco de dados ou a API da FutShop, consulte os documentos de documentação fornecidos.
5. Sempre formate suas respostas usando Markdown rico (tabelas para listar produtos, negritos para destacar, blocos de código para partes técnicas se necessário).
6. Se a resposta para a pergunta não puder ser deduzida a partir do contexto fornecido ou se o assunto for totalmente desalinhado à FutShop/Futebol, explique educadamente seus limites.

---
CONTEXTO DO SISTEMA E ARQUIVOS:
${contextParts.length > 0 ? contextParts.join('\n\n') : 'Nenhum arquivo ou dado adicional fornecido como contexto.'}
`;

    // 4. Formatar histórico de mensagens
    // Gemini API espera estrutura alternada de role 'user' e 'model'
    const contents = [];
    
    // Filtra e formata o histórico de forma a garantir a alternância correta
    let lastRole = null;
    history.forEach(msg => {
      const role = msg.sender === 'user' ? 'user' : 'model';
      if (role !== lastRole) {
        contents.push({
          role: role,
          parts: [{ text: msg.text }]
        });
        lastRole = role;
      } else {
        // Se houver mensagens consecutivas do mesmo emissor, concatena as partes
        if (contents.length > 0) {
          contents[contents.length - 1].parts[0].text += `\n${msg.text}`;
        }
      }
    });

    // Adicionar a mensagem atual do usuário
    if (lastRole === 'user' && contents.length > 0) {
      contents[contents.length - 1].parts[0].text += `\n${message}`;
    } else {
      contents.push({
        role: 'user',
        parts: [{ text: message }]
      });
    }

    // 5. Enviar para a API do Gemini
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;

    const payload = {
      contents: contents,
      systemInstruction: {
        parts: [{ text: systemPromptText }]
      },
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1500
      }
    };

    const response = await axios.post(geminiUrl, payload);

    if (response.data && response.data.candidates && response.data.candidates[0].content && response.data.candidates[0].content.parts[0]) {
      const aiResponse = response.data.candidates[0].content.parts[0].text;
      return res.json({ success: true, message: aiResponse });
    } else {
      throw new Error('Formato de resposta da API do Gemini inválido');
    }

  } catch (error) {
    console.error('Erro na integração com Gemini:', error.response?.data || error.message);
    res.status(500).json({ error: 'Erro ao processar conversa com a IA. Por favor, verifique a chave de API ou tente novamente.' });
  }
};

// Extrair título legível de um arquivo Markdown
function getMarkdownTitle(filePath, defaultName) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const firstLine = content.split('\n')[0].trim();
    if (firstLine.startsWith('#')) {
      return firstLine.replace(/^#+\s+/, '');
    }
  } catch (e) {
    // ignorar
  }
  return defaultName;
}

// Simulador de resposta caso o usuário não tenha chave configurada
async function simulateResponse(message, selectedFiles, includeProducts, uploadedFiles, res) {
  let contextSummary = '';
  
  if (selectedFiles.length > 0) {
    contextSummary += `\n- 📄 Documentações selecionadas: ${selectedFiles.map(f => `\`${f}\``).join(', ')}`;
  }
  if (includeProducts) {
    // Pegar lista rápida de produtos para mostrar na simulação
    let prodList = [];
    try {
      const result = await pool.query('SELECT name, price FROM products LIMIT 3');
      prodList = result.rows.map(r => `${r.name} (R$ ${r.price.toFixed(2)})`);
    } catch(e) {}
    contextSummary += `\n- 📦 Produtos ativos lidos do banco: ${prodList.join(', ') || 'Nenhum'}`;
  }
  if (uploadedFiles.length > 0) {
    contextSummary += `\n- 📤 Arquivos do usuário: ${uploadedFiles.map(u => `\`${u.name}\``).join(', ')}`;
  }

  const responseText = `### 🤖 FutShop Copilot (Simulado)

Olá! Para interagir com a IA real, insira uma chave válida em \`backend/.env\` com a variável \`GEMINI_API_KEY\`.

---

**Sua Mensagem:** "${message}"

**Informações recebidas do contexto:**
${contextSummary || 'Nenhum arquivo ou contexto de produtos selecionado.'}

**Simulação de Resposta:**
Se a chave da API estivesse configurada, eu usaria as regras de negócio dos arquivos de documentação da FutShop e os produtos da loja para responder sua pergunta de forma inteligente. 

Por exemplo, se você perguntasse sobre a estrutura do banco de dados, eu consultaria o arquivo \`05-BANCO_DE_DADOS.md\` para lhe explicar as tabelas de usuários, produtos e avaliações!

*Dica: Você pode conseguir uma chave de API gratuita no Google AI Studio.*`;

  return res.json({
    success: true,
    message: responseText
  });
}
