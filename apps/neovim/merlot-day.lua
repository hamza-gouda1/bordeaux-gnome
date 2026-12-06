-- Copyright (C) Hamza Gouda — Bordeaux Atelier Neovim (Merlot-Day)
vim.cmd('highlight clear')
if vim.fn.exists('syntax_on') == 1 then vim.cmd('syntax reset') end
vim.o.background = 'light'
vim.g.colors_name = 'bordeaux-merlot-day'
local hi = function(g, o) vim.api.nvim_set_hl(0, g, o) end
hi('Normal', { fg = '#2b1a1e', bg = '#fbf8f3' })
hi('NormalFloat', { fg = '#2b1a1e', bg = '#f3eee6' })
hi('FloatBorder', { fg = '#8d7e71', bg = '#f3eee6' })
hi('CursorLine', { bg = '#fdfbf7' })
hi('CursorLineNr', { fg = '#6f5218', bold = true })
hi('LineNr', { fg = '#6b575b' })
hi('Visual', { bg = '#ead9d6' })
hi('Search', { fg = '#fff7f2', bg = '#7a1c34' })
hi('StatusLine', { fg = '#2b1a1e', bg = '#f8f4ee' })
hi('Comment', { fg = '#6b575b', italic = true })
hi('String', { fg = '#136b44' })
hi('Number', { fg = '#7a4a0a' })
hi('Keyword', { fg = '#a3232e', bold = true })
hi('Function', { fg = '#2f558c' })
hi('Type', { fg = '#6f5218' })
hi('Identifier', { fg = '#2b1a1e' })
hi('DiagnosticError', { fg = '#a3232e' })
hi('DiagnosticWarn', { fg = '#7a4a0a' })
hi('DiagnosticOk', { fg = '#136b44' })
vim.g.terminal_color_0 = '#4a3a3e'
vim.g.terminal_color_1 = '#a3232e'
vim.g.terminal_color_2 = '#136b44'
vim.g.terminal_color_3 = '#7a4a0a'
vim.g.terminal_color_4 = '#2f558c'
vim.g.terminal_color_5 = '#7b2c6e'
vim.g.terminal_color_6 = '#1f6a66'
vim.g.terminal_color_7 = '#5a494d'
vim.g.terminal_color_8 = '#6e5a5e'
vim.g.terminal_color_9 = '#c0343f'
vim.g.terminal_color_10 = '#296c44'
vim.g.terminal_color_11 = '#946016'
vim.g.terminal_color_12 = '#3f6caa'
vim.g.terminal_color_13 = '#963f87'
vim.g.terminal_color_14 = '#1d6d68'
vim.g.terminal_color_15 = '#2b1a1e'
