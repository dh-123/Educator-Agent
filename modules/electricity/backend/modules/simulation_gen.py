import os

def generate_q29_interactive_simulation(output_filename):
    """
    神经符号交互生成器：针对题目 Q29 自动生成包含物理引擎和动态渲染的 HTML 交互文件。
    """
    print(f"🚀 启动神经符号代码生成引擎...")
    
    # 这里的 HTML 和 JS 代码，在你的最终系统里，可以由大模型基于题目动态拼接生成。
    html_content = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <title>Q29 动态电路仿真支架</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, sans-serif; background-color: #f4f7f6; display: flex; justify-content: center; padding: 30px; }
        .container { background: white; padding: 30px; border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.1); width: 850px; text-align: center; }
        .header { margin-bottom: 20px; border-bottom: 2px solid #eee; padding-bottom: 10px; }
        .dashboard { display: flex; justify-content: space-around; background: #2c3e50; color: white; padding: 15px; border-radius: 8px; margin-bottom: 20px; font-weight: bold; }
        .highlight { color: #f1c40f; font-size: 1.2em; }
        button { background: #3498db; color: white; border: none; padding: 12px 24px; font-size: 16px; border-radius: 6px; cursor: pointer; transition: 0.3s; box-shadow: 0 4px 6px rgba(0,0,0,0.1); }
        button:hover { background: #2980b9; transform: translateY(-2px); }
        .canvas-container { margin-top: 20px; border: 1px solid #ddd; background: #fafafa; border-radius: 8px; overflow: hidden; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h2>⚡ 题目 29：开关闭合对灯泡亮度的影响</h2>
            <p>探索物理定律：观察开关状态如何动态改变总电阻、电流流速以及灯泡的发热功率。</p>
        </div>
        
        <div class="dashboard">
            <div>干路总电流 (I): <span id="val_i" class="highlight">0.00</span> A</div>
            <div>灯泡 A 功率 (P_A): <span id="val_pa" class="highlight">0.00</span> W</div>
            <div>灯泡 B 功率 (P_B): <span id="val_pb" class="highlight">0.00</span> W</div>
        </div>

        <button id="switchBtn" onclick="toggleSwitch()">🔌 当前状态：开关 断开 (点击闭合)</button>

        <div class="canvas-container">
            <canvas id="circuitCanvas" width="800" height="400"></canvas>
        </div>
    </div>

    <script>
        const canvas = document.getElementById('circuitCanvas');
        const ctx = canvas.getContext('2d');
        
        // 物理引擎状态
        let isClosed = false;
        const V = 12.0; // 电源 12V
        const R_A = 10.0, R_B = 10.0, R_C = 10.0; // 三个灯泡电阻均为 10欧姆
        
        let I_total = 0, P_A = 0, P_B = 0, P_C = 0;
        let I_B = 0, I_C = 0; // 支路电流

        // 动画粒子 (电子)
        let particles = Array.from({length: 30}, (_, i) => i / 30);

        function updatePhysics() {
            if (!isClosed) {
                // 断开状态：A 和 B 串联 (C断路)
                const R_total = R_A + R_B; // 20欧姆
                I_total = V / R_total;     // 0.6A
                I_B = I_total;
                I_C = 0;
                P_A = I_total * I_total * R_A; // 3.6W
                P_B = I_total * I_total * R_B; // 3.6W
                P_C = 0;
            } else {
                // 闭合状态：B 和 C 并联，再跟 A 串联
                const R_BC = (R_B * R_C) / (R_B + R_C); // 并联 5欧姆
                const R_total = R_A + R_BC;             // 15欧姆
                I_total = V / R_total;                  // 0.8A (总电流变大！)
                
                const V_BC = I_total * R_BC;            // 并联区电压 4V
                I_B = V_BC / R_B;                       // 0.4A
                I_C = V_BC / R_C;                       // 0.4A
                
                P_A = I_total * I_total * R_A;          // 6.4W (A变亮！)
                P_B = I_B * I_B * R_B;                  // 1.6W (B变暗！)
                P_C = I_C * I_C * R_C;                  // 1.6W
            }

            // 更新 DOM 数据
            document.getElementById('val_i').innerText = I_total.toFixed(2);
            document.getElementById('val_pa').innerText = P_A.toFixed(2);
            document.getElementById('val_pb').innerText = P_B.toFixed(2);
            
            document.getElementById('switchBtn').innerText = isClosed ? "🔌 当前状态：开关 已闭合 (点击断开)" : "🔌 当前状态：开关 断开 (点击闭合)";
            document.getElementById('switchBtn').style.background = isClosed ? "#e74c3c" : "#3498db";
        }

        function toggleSwitch() {
            isClosed = !isClosed;
            updatePhysics();
        }

        // 辅助绘图函数：画灯泡(带物理发光特效)
        function drawBulb(x, y, label, power) {
            ctx.save();
            ctx.translate(x, y);
            
            // 发光特效：完全基于物理功率 P
            if (power > 0) {
                ctx.shadowBlur = Math.min(power * 10, 60); // 功率决定光晕大小
                // 功率越高越偏黄白，越低越偏暗红
                ctx.shadowColor = power > 5 ? '#f1c40f' : (power > 2 ? '#e67e22' : '#e74c3c');
                ctx.strokeStyle = ctx.shadowColor;
            } else {
                ctx.strokeStyle = '#333';
            }
            
            // 画圆圈和里面的锯齿(钨丝)
            ctx.beginPath();
            ctx.arc(0, 0, 25, 0, Math.PI * 2);
            ctx.lineWidth = 3;
            ctx.stroke();
            
            ctx.beginPath();
            ctx.moveTo(-15, 0); ctx.lineTo(-8, -10); ctx.lineTo(0, 10); ctx.lineTo(8, -10); ctx.lineTo(15, 0);
            ctx.stroke();
            ctx.restore();
            
            // 文本绝对不会乱码
            ctx.fillStyle = '#2c3e50';
            ctx.font = 'bold 20px Arial';
            ctx.fillText(label, x - 8, y - 35);
        }

        function render() {
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            // 1. 画基础导线 (深灰色)
            ctx.strokeStyle = '#2c3e50';
            ctx.lineWidth = 4;
            
            // 主回路
            ctx.beginPath(); ctx.rect(150, 250, 500, 100); ctx.stroke();
            // 上方并联支路 (C的支路)
            ctx.beginPath(); ctx.moveTo(350, 250); ctx.lineTo(350, 100); ctx.lineTo(650, 100); ctx.lineTo(650, 250); ctx.stroke();

            // 2. 画电池
            ctx.fillStyle = '#fafafa'; ctx.fillRect(380, 330, 40, 40);
            ctx.beginPath(); ctx.moveTo(390, 340); ctx.lineTo(390, 360); ctx.lineWidth=6; ctx.stroke(); // 短
            ctx.beginPath(); ctx.moveTo(410, 335); ctx.lineTo(410, 365); ctx.lineWidth=3; ctx.stroke(); // 长
            ctx.fillStyle = '#333'; ctx.fillText('12V', 400, 385);

            // 3. 画开关
            ctx.fillStyle = '#fafafa'; ctx.fillRect(400, 90, 60, 20); // 擦除线条
            ctx.beginPath();
            ctx.moveTo(400, 100);
            if (isClosed) {
                ctx.lineTo(460, 100); // 闭合
            } else {
                ctx.lineTo(450, 70);  // 断开翘起
            }
            ctx.lineWidth = 4; ctx.stroke();
            ctx.beginPath(); ctx.arc(400, 100, 4, 0, Math.PI*2); ctx.fill();
            ctx.beginPath(); ctx.arc(460, 100, 4, 0, Math.PI*2); ctx.fill();

            // 4. 画灯泡并注入物理功率
            ctx.fillStyle = '#fafafa'; 
            ctx.fillRect(225, 225, 50, 50); drawBulb(250, 250, 'A', P_A);
            ctx.fillRect(475, 225, 50, 50); drawBulb(500, 250, 'B', P_B);
            ctx.fillRect(475, 75, 50, 50);  drawBulb(500, 100, 'C', P_C);

            // 5. 画流动的粒子 (电子)
            ctx.fillStyle = '#3498db';
            particles.forEach((p, index) => {
                // 全局粒子运动
                particles[index] = (p + I_total * 0.005) % 1;
                let progress = particles[index];
                
                // 简单的路径映射算法 (主回路长度大约 1200)
                let len = 1200;
                let curr = progress * len;
                let x = 150, y = 350;
                
                // 底部导线
                if(curr < 500) { x = 650 - curr; y = 350; }
                // 左侧上升
                else if(curr < 600) { x = 150; y = 350 - (curr - 500); }
                // 顶部导线 (到达节点前)
                else if(curr < 800) { x = 150 + (curr - 600); y = 250; }
                else {
                    // 进入并联分流区域
                    let remaining = curr - 800; // 剩余 400 的路程
                    
                    // 根据支路电流决定粒子走哪条路 (伪随机分流)
                    let goesUp = isClosed && (index % 2 === 0); 
                    
                    if(goesUp) {
                        // 走上方 C 支路
                        if(remaining < 100) { x = 350; y = 250 - remaining; }
                        else if(remaining < 400) { x = 350 + (remaining-100); y = 100; }
                    } else {
                        // 走中间 B 支路
                        if(remaining < 300) { x = 350 + remaining; y = 250; }
                        else { x = 650; y = 250 + (remaining-300); }
                    }
                }
                
                ctx.beginPath();
                ctx.arc(x, y, 5, 0, Math.PI * 2);
                ctx.fill();
            });

            requestAnimationFrame(render);
        }

        // 启动系统
        updatePhysics();
        render();
    </script>
</body>
</html>
"""
    
    # 确保 data 目录存在
    os.makedirs("data", exist_ok=True)
    out_path = os.path.join("data", "q29_interactive_simulation.html")
    
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(html_content)
        
    print(f"✅ Q29 仿真支架已生成！请在左侧文件栏找到并下载：{out_path}")

if __name__ == "__main__":
    # 加上我们想要保存的文件名参数
    generate_q29_interactive_simulation("q29_interactive_simulation.html")