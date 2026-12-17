document.addEventListener('DOMContentLoaded', () => {
    // 1. Determine Relative Path
    const path = window.location.pathname;

    // Check depth based on known subdirectories
    // If we are in pages, simulations, tutorials (non-interactive), tools, or blog
    let rootPath = "./";
    if (path.includes("/pages/") || path.includes("/simulations/") || path.includes("/tutorials/") || path.includes("/tools/") || path.includes("/blog/") || path.includes("/science/")) {
        rootPath = "../";
    }

    // NOTE: This logic assumes a flat structure within these subdirectories (depth 1).
    // If nested folders are added (e.g. tutorials/advanced/), this logic will need update.

    // 2. Define Navigation HTML
    // We use rootPath to ensure links point to the correct location
    const navHTML = `
    <nav class="nav" id="nav">
        <canvas id="brand-particles"></canvas>
        <div class="nav-content">
            <a href="${rootPath}" class="nav-brand" id="navBrand">
                <span>Mitchell</span>Hooymans
            </a>
            <ul class="nav-links">
                <li class="dropdown" id="nav-profile-dropdown">
                    <a href="javascript:void(0)" class="dropbtn" id="nav-profile-toggle">Profile <i class="fas fa-chevron-down"></i></a>
                    <div class="dropdown-content">
                        <a href="${rootPath}pages/about.html" id="nav-about">About Me</a>
                        <a href="${rootPath}pages/research.html" id="nav-research">Research</a>
                        <a href="${rootPath}pages/cv.html" id="nav-cv">CV</a>
                    </div>
                </li>
                <li class="dropdown" id="nav-resources-dropdown">
                    <a href="javascript:void(0)" class="dropbtn" id="nav-resources-toggle">Resources <i class="fas fa-chevron-down"></i></a>
                    <div class="dropdown-content">
                        <a href="${rootPath}pages/tutorials.html" id="nav-tutorials">Tutorials</a>
                        <a href="${rootPath}pages/simulations.html" id="nav-simulations">Simulations</a>
                        <a href="${rootPath}pages/tools.html" id="nav-tools">Tools</a>
                        <a href="${rootPath}pages/talks.html" id="nav-talks">Talks</a>
                    </div>
                </li>
                <li><a href="${rootPath}pages/blog.html" id="nav-blog">Blog</a></li>
                <li><a href="${rootPath}pages/photography.html" id="nav-photography">Photography</a></li>
                <li><a href="${rootPath}pages/contact.html" id="nav-contact">Contact</a></li>
                <li><button class="nav-search-btn" id="navSearchTrigger" aria-label="Search">
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="search-icon-svg">
                        <circle cx="11" cy="11" r="8"></circle>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                </button></li>
            </ul>
            <button class="nav-toggle" id="navToggle" aria-label="Toggle navigation">
                <span></span>
                <span></span>
                <span></span>
            </button>
        </div>
    </nav>
    <div class="mobile-menu" id="mobileMenu">
        <a href="${rootPath}pages/about.html" id="mobile-about">About Me</a>
        <a href="${rootPath}pages/research.html" id="mobile-research">Research</a>
        <a href="${rootPath}pages/cv.html" id="mobile-cv">CV</a>
        <a href="${rootPath}pages/tutorials.html" id="mobile-tutorials">Tutorials</a>
        <a href="${rootPath}pages/simulations.html" id="mobile-simulations">Simulations</a>
        <a href="${rootPath}pages/tools.html" id="mobile-tools">Tools</a>
        <a href="${rootPath}pages/talks.html" id="mobile-talks">Talks</a>
        <a href="${rootPath}pages/blog.html" id="mobile-blog">Blog</a>
        <a href="${rootPath}pages/photography.html" id="mobile-photography">Photography</a>
        <a href="${rootPath}pages/contact.html" id="mobile-contact">Contact</a>
        <a href="javascript:void(0)" id="mobileSearchTrigger" style="color: var(--color-accent);">Search Site <i class="fas fa-search"></i></a>
    </div>
    `;

    // 3. Inject HTML
    const placeholder = document.getElementById('navbar-placeholder');
    if (!placeholder) {
        console.warn("Navbar placeholder not found on this page.");
        return;
    }
    placeholder.innerHTML = navHTML;

    // 4. Set Active State
    const setActive = (id) => {
        const el = document.getElementById(id);
        if (el) el.classList.add('active');
    };

    // Simple robust check: specific filename matching
    if (path.includes("about.html")) { setActive('nav-about'); setActive('mobile-about'); setActive('nav-profile-toggle'); }
    else if (path.includes("research.html")) { setActive('nav-research'); setActive('mobile-research'); setActive('nav-profile-toggle'); }
    else if (path.includes("cv.html")) { setActive('nav-cv'); setActive('mobile-cv'); setActive('nav-profile-toggle'); }
    else if (path.includes("tutorials")) { setActive('nav-tutorials'); setActive('mobile-tutorials'); setActive('nav-resources-toggle'); }
    else if (path.includes("simulations")) { setActive('nav-simulations'); setActive('mobile-simulations'); setActive('nav-resources-toggle'); }
    else if (path.includes("tools")) { setActive('nav-tools'); setActive('mobile-tools'); setActive('nav-resources-toggle'); }
    else if (path.includes("talks")) { setActive('nav-talks'); setActive('mobile-talks'); setActive('nav-resources-toggle'); }
    else if (path.includes("blog")) { setActive('nav-blog'); setActive('mobile-blog'); }
    else if (path.includes("photography.html")) { setActive('nav-photography'); setActive('mobile-photography'); }
    else if (path.includes("contact.html")) { setActive('nav-contact'); setActive('mobile-contact'); }

    // 5. Initialize Interactive Elements (Scroll & Mobile Toggle)
    const nav = document.getElementById('nav');
    const navToggle = document.getElementById('navToggle');
    const mobileMenu = document.getElementById('mobileMenu');

    // Scroll Effect
    const handleScroll = () => {
        if (window.scrollY > 50) {
            nav.classList.add('scrolled');
        } else {
            nav.classList.remove('scrolled');
        }
    };
    window.addEventListener('scroll', handleScroll);
    handleScroll(); // Check initial state

    // Mobile Menu Toggle
    if (navToggle && mobileMenu) {
        navToggle.addEventListener('click', () => {
            mobileMenu.classList.toggle('open');
            // Optional: Animate hamburger icon if CSS supports it
            navToggle.classList.toggle('active');
        });

        // Close mobile menu when clicking a link
        mobileMenu.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', () => {
                mobileMenu.classList.remove('open');
                navToggle.classList.remove('active');
            });
        });
    }
    // 6. Navbar Starfield Effect (Hi-DPI twinkling stars, subtle cursor constellation shimmer, shooting stars)
    const brandCanvas = document.getElementById('brand-particles');
    const brandLink = document.getElementById('navBrand');
    const navContainer = document.getElementById('nav');

    if (brandCanvas && brandLink && navContainer) {
        const ctx = brandCanvas.getContext('2d');
        const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        const starConfig = {
            starCount: 72,
            twinkleSpeedMin: 0.025,
            twinkleSpeedMax: 0.08,
            fadeSpeed: 0.045,
            shootingStarInterval: 145
        };

        // Spectral tints: white, ice-blue B/A, pale gold F/G, rare soft amber K
        const STAR_COLORS = [
            '255, 255, 255',
            '255, 255, 255',
            '125, 211, 252',
            '186, 230, 253',
            '254, 240, 138',
            '253, 186, 116'
        ];

        let stars = [];
        let shootingStars = [];
        let animationId = null;
        let isHovering = false;
        let frameCount = 0;
        let sceneLife = 0;
        let cssW = 0, cssH = 0, dpr = 1;
        let mouseX = -999, mouseY = -999;
        let lastBrandMeteor = 0;

        function resizeCanvas() {
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            cssW = navContainer.offsetWidth || 300;
            cssH = navContainer.offsetHeight || 60;
            brandCanvas.width = Math.round(cssW * dpr);
            brandCanvas.height = Math.round(cssH * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        setTimeout(resizeCanvas, 100);
        window.addEventListener('resize', resizeCanvas);

        function getArea() {
            return { x: 0, y: 0, w: cssW || navContainer.offsetWidth, h: cssH || navContainer.offsetHeight };
        }

        class Star {
            constructor(area) {
                this.x = area.x + Math.random() * area.w;
                this.y = area.y + Math.random() * area.h;
                const r = Math.random();
                this.isBright = r > 0.88;
                this.hasCross = r > 0.965;
                this.size = this.isBright ? (1.15 + Math.random() * 0.75) : (0.5 + Math.random() * 0.95);
                this.phase = Math.random() * Math.PI * 2;
                this.speed = starConfig.twinkleSpeedMin + Math.random() * (starConfig.twinkleSpeedMax - starConfig.twinkleSpeedMin);
                this.color = STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)];
            }
            draw(alpha, boost) {
                const twinkle = reducedMotion
                    ? 0.65
                    : (0.28 + 0.72 * (0.5 + 0.5 * Math.sin(frameCount * this.speed + this.phase)));
                const a = Math.min(1, twinkle * alpha * (1 + boost * 0.55));
                if (this.isBright && a > 0.15) {
                    ctx.beginPath();
                    ctx.arc(this.x, this.y, this.size * 3.1, 0, Math.PI * 2);
                    ctx.fillStyle = `rgba(${this.color}, ${(a * 0.16).toFixed(3)})`;
                    ctx.fill();
                }
                if (this.hasCross && a > 0.25) {
                    const arm = this.size * 2.8;
                    ctx.strokeStyle = `rgba(${this.color}, ${(a * 0.45).toFixed(3)})`;
                    ctx.lineWidth = 0.6;
                    ctx.beginPath();
                    ctx.moveTo(this.x - arm, this.y); ctx.lineTo(this.x + arm, this.y);
                    ctx.moveTo(this.x, this.y - arm); ctx.lineTo(this.x, this.y + arm);
                    ctx.stroke();
                }
                ctx.beginPath();
                ctx.arc(this.x, this.y, this.size * (1 + boost * 0.25), 0, Math.PI * 2);
                ctx.fillStyle = `rgba(${this.color}, ${a.toFixed(3)})`;
                ctx.fill();
            }
        }

        class ShootingStar {
            constructor(area, fromLeft) {
                const spawnLeft = fromLeft || Math.random() < 0.45;
                this.x = spawnLeft ? -16 : (Math.random() * area.w * 0.65);
                this.y = spawnLeft ? (Math.random() * area.h * 0.45) : -6;
                const speed = 6.2 + Math.random() * 3.4;
                const angle = 0.16 + Math.random() * 0.16;
                this.vx = Math.cos(angle) * speed;
                this.vy = Math.sin(angle) * speed;
                this.tailLength = 34 + Math.random() * 24;
                this.life = 1;
                this.area = area;
            }
            update() {
                this.x += this.vx;
                this.y += this.vy;
                this.life -= 0.014;
                if (this.x > this.area.w + 45 || this.y > this.area.h + 40) {
                    this.life = 0;
                }
            }
            draw(alpha) {
                const mag = Math.hypot(this.vx, this.vy) || 1;
                const tailX = this.x - (this.vx / mag) * this.tailLength;
                const tailY = this.y - (this.vy / mag) * this.tailLength;
                const a = Math.max(0, this.life) * alpha;
                if (a <= 0.01) return;

                const grad = ctx.createLinearGradient(tailX, tailY, this.x, this.y);
                grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
                grad.addColorStop(0.55, `rgba(125, 211, 252, ${(a * 0.52).toFixed(3)})`);
                grad.addColorStop(1, `rgba(255, 255, 255, ${a.toFixed(3)})`);
                ctx.strokeStyle = grad;
                ctx.lineWidth = 1.45;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(tailX, tailY);
                ctx.lineTo(this.x, this.y);
                ctx.stroke();

                // Soft glowing meteor head
                ctx.beginPath();
                ctx.arc(this.x, this.y, 3.2, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(186, 230, 253, ${(a * 0.32).toFixed(3)})`;
                ctx.fill();
                ctx.beginPath();
                ctx.arc(this.x, this.y, 1.3, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(3)})`;
                ctx.fill();
            }
        }

        function animate() {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, cssW, cssH);
            frameCount++;

            sceneLife = isHovering
                ? Math.min(1, sceneLife + 0.075)
                : Math.max(0, sceneLife - starConfig.fadeSpeed);

            if (isHovering) {
                const area = getArea();
                while (stars.length < starConfig.starCount && stars.length < frameCount * 4) {
                    stars.push(new Star(area));
                }
                if (!reducedMotion && Math.random() < 1 / starConfig.shootingStarInterval && shootingStars.length < 2) {
                    shootingStars.push(new ShootingStar(area, false));
                }
            }

            if (sceneLife > 0) {
                // Subtle cursor-tracking ambient nebula glow
                if (mouseX >= -80 && mouseX <= cssW + 80) {
                    const glow = ctx.createRadialGradient(mouseX, mouseY, 0, mouseX, mouseY, 120);
                    glow.addColorStop(0, `rgba(56, 189, 248, ${(0.095 * sceneLife).toFixed(3)})`);
                    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
                    ctx.fillStyle = glow;
                    ctx.fillRect(0, 0, cssW, cssH);
                }

                // Draw stars and ultra-faint constellation lines near cursor
                const near = [];
                for (let i = 0; i < stars.length; i++) {
                    const s = stars[i];
                    const d = Math.hypot(s.x - mouseX, s.y - mouseY);
                    const boost = d < 72 ? (1 - d / 72) : 0;
                    if (boost > 0.15) near.push([s, boost]);
                    s.draw(sceneLife, boost);
                }
                if (near.length > 1) {
                    ctx.lineWidth = 0.6;
                    for (let i = 0; i < near.length; i++) {
                        for (let j = i + 1; j < near.length; j++) {
                            const [a, ba] = near[i], [b, bb] = near[j];
                            const dist = Math.hypot(a.x - b.x, a.y - b.y);
                            if (dist < 46) {
                                const la = (1 - dist / 46) * Math.min(ba, bb) * sceneLife * 0.22;
                                ctx.strokeStyle = `rgba(125, 211, 252, ${la.toFixed(3)})`;
                                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
                            }
                        }
                    }
                }
            }

            for (let i = 0; i < shootingStars.length; i++) {
                shootingStars[i].update();
                shootingStars[i].draw(sceneLife);
                if (shootingStars[i].life <= 0) {
                    shootingStars.splice(i, 1);
                    i--;
                }
            }

            if (sceneLife <= 0) {
                stars = [];
                mouseX = -999; mouseY = -999;
            }

            if (sceneLife > 0 || shootingStars.length > 0 || isHovering) {
                animationId = requestAnimationFrame(animate);
            } else {
                animationId = null;
            }
        }

        navContainer.addEventListener('mouseenter', e => {
            isHovering = true;
            resizeCanvas();
            const r = navContainer.getBoundingClientRect();
            mouseX = e.clientX - r.left; mouseY = e.clientY - r.top;
            if (!animationId) animate();
        });
        navContainer.addEventListener('mousemove', e => {
            const r = navContainer.getBoundingClientRect();
            mouseX = e.clientX - r.left; mouseY = e.clientY - r.top;
        });
        navContainer.addEventListener('mouseleave', () => {
            isHovering = false;
        });
        // Reward hovering the brand name with a gentle shooting star (debounced)
        brandLink.addEventListener('mouseenter', () => {
            const now = performance.now();
            if (!reducedMotion && now - lastBrandMeteor > 1800 && shootingStars.length < 2) {
                lastBrandMeteor = now;
                shootingStars.push(new ShootingStar(getArea(), true));
                if (!animationId) animate();
            }
        });
    }

    // 7. Inject Search Module 
    if (!document.getElementById('site-search-script')) {
        const searchScript = document.createElement('script');
        searchScript.id = 'site-search-script';
        searchScript.src = `${rootPath}js/search.js`;
        document.body.appendChild(searchScript);
    }
});
